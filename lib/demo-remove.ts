/**
 * Removing a demo: its local folder and git branch, and (each one only if asked) its CMS application,
 * start page and asset folder.
 *
 * This is the most dangerous thing the manager does, so the rules are strict and all of them are enforced
 * here on the server, whatever the page sent:
 *
 *  - The demo is picked by its branch from git's own list. Its folder comes from git, never from the request.
 *  - The person has to type the branch name to confirm, and has to tick what to remove. Nothing is implied.
 *  - A fresh plan is made on every request. Anything that is "protected" (not clearly this demo's own) or
 *    "blocked" (unsaved work, a running server) stops the whole request before anything is deleted.
 *  - CMS items are only deleted if they are clearly this demo's own: not a built-in or shared folder, not the
 *    shared content or assets root, not used by another demo, and sitting directly under the shared root
 *    (which is where site:new puts them). Anything else is left alone, and the page says why.
 *  - CMS parts go first (they need the credentials in the demo's .env, which disappear with the folder),
 *    then the local folder and branch. The first failure stops everything after it, and the result lists
 *    exactly what was done.
 *  - Commands run without a shell, with fixed arguments after `--`. Branch names are checked first.
 *  - Nothing is logged with names or values, and errors from git or the CMS are never passed on.
 */
import { rmdir } from "node:fs/promises";
import path from "node:path";
import { BASE_REPO, baseCodePath, git } from "./base-repo";
import {
  BUILT_IN_NAMES,
  CmsStatusError,
  applicationKeyFor,
  cmsDelete,
  cmsExportUrl,
  cmsGet,
  editorUrl,
  failureFrom,
  getCmsAssetFolder,
  nameOf,
  openSession,
  readDemoSettings,
  type CmsFailure,
  type Session,
} from "./demo-cms";
import { isManagedSiteRunning } from "./demo-sites";
import { getDemo, listDemos, type Demo } from "./demos";

const BRANCH_OK = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const HEX32 = /^[0-9a-f]{32}$/;
const GIT_REMOVE_TIMEOUT_MS = 5 * 60_000; // deleting node_modules can take a while

/** `will-delete`: this can be removed. `missing`: already gone or never set. `protected`: not clearly this demo's own, so it won't be touched. `unavailable`: the CMS couldn't be asked. */
export type RemovalPage = { key: string; name: string | null; type: string | null; /** Where the CMS editor opens it, or null if the demo's CMS address isn't usable. */ url: string | null };
export type RemovalPart = {
  state: "will-delete" | "missing" | "protected" | "unavailable";
  label: string;
  detail: string | null;
  key: string | null;
  /** For the start page: a sample of the pages that go with it (the page itself first), so the person can check them in the CMS. */
  pages?: RemovalPage[];
  /** How many more sit directly under the start page than are listed in `pages`. */
  pagesMore?: number;
};
/** unsavedCommits: the branch has commits that exist nowhere else. That isn't a block: ticking the box is the person's choice to discard them. */
export type RemovalLocal = { state: "will-delete" | "blocked"; path: string; reasons: string[]; unsavedCommits: boolean };
export type RemovalPlan =
  | { state: "ok"; branch: string; name: string; prefix: string | null; exportUrl: string | null; local: RemovalLocal; application: RemovalPart; startPage: RemovalPart; assetFolder: RemovalPart }
  | { state: "not-found" }
  | { state: "forbidden" };

export type RemovalSelection = { local: boolean; application: boolean; startPage: boolean; assetFolder: boolean };
export type RemovalStep = { label: string; outcome: "removed" | "already-gone" | "failed" | "skipped"; note?: string };
export type RemovalResult = { ok: boolean; message: string; steps: RemovalStep[]; problems?: string[]; localRemoved: boolean };

const norm = (value: string | undefined): string => (value ?? "").replace(/-/g, "").trim().toLowerCase();
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// ───────────────────────── The plan ─────────────────────────

async function localPart(demo: Demo, baseDir: string): Promise<RemovalLocal> {
  const reasons: string[] = [];
  let unsavedCommits = false;
  const here = path.resolve(process.cwd());
  const dir = path.resolve(demo.path);

  if (demo.branch === BASE_REPO.branch) reasons.push("This is the base branch, which is never removed here.");
  if (!BRANCH_OK.test(demo.branch)) reasons.push("The branch name has characters this tool won't handle. Remove it with git yourself.");
  if (here === dir || here.startsWith(dir + path.sep)) reasons.push("The manager itself is running from this folder.");
  if (demo.broken) reasons.push("Git can't find the folder, so there's nothing to remove here. Clean up with: git worktree prune");
  if (demo.running || isManagedSiteRunning(demo.branch)) reasons.push("The local server is running or starting. Stop it first.");

  if (!demo.broken && BRANCH_OK.test(demo.branch)) {
    try {
      const changes = (await git(["status", "--porcelain"], demo.path)).split("\n").filter(Boolean).length;
      if (changes > 0) reasons.push(`${plural(changes, "file has", "files have")} uncommitted changes. Commit or discard ${changes === 1 ? "it" : "them"} first.`);
    } catch {
      reasons.push("Couldn't check for uncommitted changes.");
    }
    try {
      // If any other branch, remote branch or tag contains this branch's latest commit, then every commit on
      // the branch is on that ref too (a ref holds all of its ancestors), so nothing can be lost.
      const holders = (await git(["for-each-ref", "--format=%(refname)", "--contains", `refs/heads/${demo.branch}`, "refs/heads", "refs/remotes", "refs/tags"], baseDir))
        .split("\n")
        .filter((ref) => ref && ref !== `refs/heads/${demo.branch}`);
      unsavedCommits = holders.length === 0;
    } catch {
      reasons.push("Couldn't check for unsaved commits.");
    }
  }
  return { state: reasons.length ? "blocked" : "will-delete", path: demo.path, reasons, unsavedCommits };
}

async function inspectContent(session: Session, key: string): Promise<{ exists: false } | { exists: true; container: string; contentType: string | null }> {
  try {
    const item = (await cmsGet(session, `/v1/content/${key}`)) as { container?: unknown; contentType?: unknown } | null;
    return { exists: true, container: norm(typeof item?.container === "string" ? item.container : ""), contentType: typeof item?.contentType === "string" ? item.contentType : null };
  } catch (error) {
    if (error instanceof CmsStatusError && error.status === 404) return { exists: false };
    throw error;
  }
}

/**
 * The shared roots, worked out the way site:new works them out (so they agree with where it puts new demos):
 * the base code's .env points at the roots themselves, or at a start page / folder, in which case the root is its parent.
 * Null if they can't be worked out, in which case nothing in the CMS is treated as safe to delete.
 */
async function resolveRoots(session: Session, baseHome: string, baseAsset: string): Promise<{ contentRoot: string; assetsRoot: string } | null> {
  if (!HEX32.test(baseHome) || !HEX32.test(baseAsset)) return null;
  try {
    const home = await inspectContent(session, baseHome);
    if (!home.exists) return null;
    const contentRoot = !home.contentType || home.contentType === "SysContentFolder" ? baseHome : home.container;
    const asset = await inspectContent(session, baseAsset);
    if (!asset.exists) return null;
    const assetsRoot = !asset.contentType || asset.container === contentRoot ? baseAsset : asset.container;
    return HEX32.test(contentRoot) && HEX32.test(assetsRoot) ? { contentRoot, assetsRoot } : null;
  } catch {
    return null;
  }
}

/** Every application's start page, and which application is the default. Null if the list can't be read, in which case no start page is treated as safe. */
async function listStartPages(session: Session): Promise<{ byApplication: Map<string, string>; defaultStart: string } | null> {
  try {
    const byApplication = new Map<string, string>();
    let defaultStart = "";
    for (let pageIndex = 0; pageIndex < 5; pageIndex++) {
      const page = (await cmsGet(session, `/v1/applications?${new URLSearchParams({ pageIndex: String(pageIndex), pageSize: "100" })}`)) as {
        items?: { key?: unknown; isDefault?: unknown; entryPoint?: unknown }[];
      } | null;
      const items = Array.isArray(page?.items) ? page.items : [];
      for (const app of items) {
        if (typeof app?.key !== "string") continue;
        const start = typeof app.entryPoint === "string" ? norm(/^cms:\/\/content\/([0-9a-f-]{32,36})$/i.exec(app.entryPoint)?.[1]) : "";
        byApplication.set(app.key, start);
        if (app.isDefault === true) defaultStart = start;
      }
      if (items.length < 100) return { byApplication, defaultStart };
    }
    return null; // more than the limit: don't guess
  } catch {
    return null;
  }
}

const SAMPLE_SIZE = 8;

/** The start page and a few of the pages directly under it, with names, types and links, so they can be checked in the CMS. Empty if it can't be read. */
async function samplePages(session: Session, key: string): Promise<{ pages: RemovalPage[]; more: number }> {
  try {
    const cmsAddress = session.env.OPTIMIZELY_CMS_URL;
    const asPage = async (pageKey: string, type: string | null): Promise<RemovalPage> => ({ key: pageKey, name: await nameOf(session, pageKey), type, url: editorUrl(cmsAddress, pageKey) });
    const self = (await cmsGet(session, `/v1/content/${key}`)) as { contentType?: unknown } | null;
    const listing = (await cmsGet(session, `/v1/content/${key}/items?${new URLSearchParams({ pageSize: "100" })}`)) as { items?: { key?: unknown; contentType?: unknown }[]; totalCount?: unknown } | null;
    const children = (Array.isArray(listing?.items) ? listing.items : []).flatMap((item) =>
      typeof item?.key === "string" && HEX32.test(norm(item.key)) ? [{ key: norm(item.key), type: typeof item.contentType === "string" ? item.contentType : null }] : [],
    );
    const total = typeof listing?.totalCount === "number" ? listing.totalCount : children.length;
    const shown = children.slice(0, SAMPLE_SIZE);
    const pages = await Promise.all([asPage(key, typeof self?.contentType === "string" ? self.contentType : null), ...shown.map((child) => asPage(child.key, child.type))]);
    return { pages, more: Math.max(0, total - shown.length) };
  } catch {
    return { pages: [], more: 0 };
  }
}

/** The keys of a page's direct children, for the check that no other application's start page sits under it. */
async function childKeys(session: Session, key: string): Promise<string[]> {
  const page = (await cmsGet(session, `/v1/content/${key}/items?${new URLSearchParams({ pageSize: "100" })}`)) as { items?: { key?: unknown }[] } | null;
  return (Array.isArray(page?.items) ? page.items : []).flatMap((item) => (typeof item?.key === "string" ? [norm(item.key)] : []));
}

/** Works out whether a CMS item may be deleted as part of removing this demo. Fails closed: anything unclear is protected. */
async function contentPart(
  session: Session,
  label: string,
  key: string,
  rules: {
    /** Where it has to sit, or null when the CMS application itself confirms the item is this demo's. */
    parents: Set<string> | null;
    protectedKeys: Set<string>;
    usedByOthers: Set<string>;
    mustBeType?: string;
    /** Anything else that should stop the deletion: returns the reason, or null. */
    extraCheck?: () => Promise<string | null>;
    extra?: () => Promise<string | null>;
  },
): Promise<RemovalPart> {
  const protectedBecause = (detail: string): RemovalPart => ({ state: "protected", label, detail, key });
  if (!HEX32.test(key)) return protectedBecause("Its key isn't one this tool understands.");
  if (Object.hasOwn(BUILT_IN_NAMES, key)) return protectedBecause("It's one of the CMS's built-in folders, shared by every demo.");
  if (rules.parents && rules.parents.size === 0) return protectedBecause("Couldn't read the shared root from the base code's .env, so it can't be confirmed as safe to delete.");
  if (rules.protectedKeys.has(key)) return protectedBecause("It's the shared root, or the base code's own, which every demo uses.");
  if (rules.usedByOthers.has(key)) return protectedBecause("Another demo uses it too.");

  const found = await inspectContent(session, key);
  if (!found.exists) return { state: "missing", label, detail: "It's already gone from the CMS.", key };
  if (rules.mustBeType && found.contentType !== rules.mustBeType) return protectedBecause(`It isn't a ${rules.mustBeType}, so it doesn't look like one this tool created.`);
  if (rules.parents && !rules.parents.has(found.container)) return protectedBecause("It isn't in a place where demos are normally created, so it doesn't look like one this tool created.");
  const blocked = rules.extraCheck ? await rules.extraCheck() : null;
  if (blocked) return protectedBecause(blocked);
  const name = await nameOf(session, key);
  const extra = rules.extra ? await rules.extra() : null;
  return { state: "will-delete", label, detail: [name, extra].filter(Boolean).join(" · ") || null, key };
}

export async function buildRemovalPlan(branch: string, baseDir: string = baseCodePath()): Promise<RemovalPlan> {
  const demo = await getDemo(branch, baseDir);
  if (!demo) return { state: "not-found" };

  const local = await localPart(demo, baseDir);
  const appKey = applicationKeyFor(demo.branch);
  const labels = { application: `CMS application "${appKey}"`, startPage: "CMS start page and everything under it", assetFolder: "CMS asset folder and everything in it" };
  const unavailable = (detail: string): Record<"application" | "startPage" | "assetFolder", RemovalPart> => ({
    application: { state: "unavailable", label: labels.application, detail, key: null },
    startPage: { state: "unavailable", label: labels.startPage, detail, key: null },
    assetFolder: { state: "unavailable", label: labels.assetFolder, detail, key: null },
  });
  const base = { state: "ok" as const, branch: demo.branch, name: demo.name, prefix: demo.prefix, exportUrl: await cmsExportUrl(demo), local };
  const why = (failure: CmsFailure) =>
    failure.state === "no-credentials"
      ? "This demo's .env has no CMS Client ID and Secret, so the CMS can't be asked."
      : failure.state === "denied"
        ? "The CMS didn't accept this demo's Client ID and Secret."
        : "The CMS couldn't be reached. Refresh to try again.";

  const opened = await openSession(demo);
  if ("failure" in opened) return { ...base, ...unavailable(why(opened.failure)) };
  const { session } = opened;

  try {
    // What the other demos use, and the shared roots, so nothing shared is ever deleted.
    const keys = ["HOME_PAGE_CONTENT_ID", "ASSET_BASE_FOLDER_ID"];
    const [mine, root, others] = await Promise.all([
      readDemoSettings(demo.path, keys),
      readDemoSettings(baseDir, keys),
      Promise.all((await listDemos(baseDir)).filter((d) => d.branch !== demo.branch && !d.broken).map((d) => readDemoSettings(d.path, keys))),
    ]);
    const starts = await listStartPages(session);
    const roots = await resolveRoots(session, norm(root.HOME_PAGE_CONTENT_ID), norm(root.ASSET_BASE_FOLDER_ID));
    const sharedStart = new Set(others.map((o) => norm(o.HOME_PAGE_CONTENT_ID)).filter(Boolean));
    const sharedAssets = new Set(others.map((o) => norm(o.ASSET_BASE_FOLDER_ID)).filter(Boolean));

    // The application.
    let application: RemovalPart;
    let entryKey = "";
    try {
      const app = (await cmsGet(session, `/v1/applications/${appKey}`)) as { isDefault?: unknown; entryPoint?: unknown; hosts?: { authority?: unknown }[] } | null;
      entryKey = typeof app?.entryPoint === "string" ? (/^cms:\/\/content\/([0-9a-f-]{32,36})$/i.exec(app.entryPoint)?.[1] ?? "") : "";
      const hosts = (Array.isArray(app?.hosts) ? app.hosts : []).flatMap((h) => (typeof h?.authority === "string" ? [h.authority] : [])).join(", ");
      application = app?.isDefault === true
        ? { state: "protected", label: labels.application, detail: "It's the CMS's default application.", key: appKey }
        : { state: "will-delete", label: labels.application, detail: hosts || null, key: appKey };
    } catch (error) {
      if (!(error instanceof CmsStatusError && error.status === 404)) throw error;
      application = { state: "missing", label: labels.application, detail: "It's already gone from the CMS.", key: appKey };
    }

    // The start page: what the application points at, which must agree with the demo's own .env.
    const startKey = norm(entryKey) || norm(mine.HOME_PAGE_CONTENT_ID);
    let startPage: RemovalPart;
    if (!startKey) startPage = { state: "missing", label: labels.startPage, detail: "This demo has no start page set.", key: null };
    else if (norm(entryKey) && norm(mine.HOME_PAGE_CONTENT_ID) && norm(entryKey) !== norm(mine.HOME_PAGE_CONTENT_ID)) {
      startPage = { state: "protected", label: labels.startPage, detail: "The CMS application and this demo's .env point at different start pages, so it isn't clear which is this demo's.", key: startKey };
    } else {
      if (!starts) {
        startPage = { state: "protected", label: labels.startPage, detail: "Couldn't read the CMS's list of applications, so it can't be confirmed that no other application uses this page.", key: startKey };
      } else {
        // Other applications' start pages (and the default one) are never this demo's to delete.
        const otherStarts = new Set([...starts.byApplication].filter(([key]) => key !== appKey).map(([, start]) => start).filter(Boolean));
        const confirmedByApplication = norm(entryKey) === startKey; // this demo's own application points at it
        startPage = await contentPart(session, labels.startPage, startKey, {
          // Confirmed by its own application: that is who it belongs to, wherever it sits (older demos sit under another page).
          // Known only from the .env: it has to be where site:new puts start pages.
          parents: confirmedByApplication ? null : new Set([roots?.contentRoot ?? ""].filter(Boolean)),
          protectedKeys: new Set([norm(root.HOME_PAGE_CONTENT_ID), roots?.contentRoot ?? "", starts.defaultStart, ...otherStarts].filter(Boolean)),
          usedByOthers: new Set([...sharedStart, ...otherStarts]),
          extraCheck: async () => ((await childKeys(session, startKey)).some((child) => otherStarts.has(child) || child === starts.defaultStart) ? "Another application's start page sits directly under it." : null),
        });
        if (startPage.state === "will-delete") {
          const sample = await samplePages(session, startKey);
          startPage = { ...startPage, pages: sample.pages, pagesMore: sample.more };
        }
      }
    }

    // The asset folder.
    const assetKey = norm(mine.ASSET_BASE_FOLDER_ID);
    const assetFolder: RemovalPart = !assetKey
      ? { state: "missing", label: labels.assetFolder, detail: "This demo has no asset folder set.", key: null }
      : await contentPart(session, labels.assetFolder, assetKey, {
          parents: new Set([roots?.assetsRoot ?? ""].filter(Boolean)),
          protectedKeys: new Set([norm(root.ASSET_BASE_FOLDER_ID), roots?.assetsRoot ?? ""].filter(Boolean)),
          usedByOthers: sharedAssets,
          mustBeType: "SysContentFolder",
          extra: async () => {
            const folder = await getCmsAssetFolder(demo);
            return folder.state === "ok" ? (folder.total === 0 ? "empty" : `${folder.total}${folder.capped ? "+" : ""} ${folder.total === 1 ? "item" : "items"} inside`) : null;
          },
        });

    return { ...base, application, startPage, assetFolder };
  } catch (error) {
    const failure = failureFrom(error);
    return { ...base, ...unavailable(why(failure)) };
  }
}

// ───────────────────────── Doing it ─────────────────────────

const busy = new Set<string>(); // one removal at a time per demo

const failed = (message: string, extra: Partial<RemovalResult> = {}): RemovalResult => ({ ok: false, message, steps: [], localRemoved: false, ...extra });

function deleteNote(error: unknown): string {
  if (error instanceof CmsStatusError && (error.status === 401 || error.status === 403)) return "The CMS didn't allow it. The API key needs admin access to delete.";
  if (error instanceof CmsStatusError && error.status === 412) return "It changed in the CMS while this was running. Refresh and try again.";
  return "The CMS couldn't delete it, or couldn't be reached. Refresh and try again.";
}

async function removeLocal(demo: Demo, baseDir: string): Promise<{ steps: RemovalStep[]; ok: boolean }> {
  const steps: RemovalStep[] = [];
  try {
    // Not --force: git itself refuses if anything unsaved is left in the folder.
    await git(["worktree", "remove", "--", demo.path], baseDir, GIT_REMOVE_TIMEOUT_MS);
    steps.push({ label: "Local folder", outcome: "removed" });
  } catch {
    steps.push({ label: "Local folder", outcome: "failed", note: "Git couldn't remove it. Check that no editor or terminal has the folder open, then try again." });
    steps.push({ label: "Git branch", outcome: "skipped" });
    return { steps, ok: false };
  }
  try {
    // -D: the person ticked the box knowing the plan may have warned that some commits exist nowhere else.
    await git(["branch", "-D", "--", demo.branch], baseDir);
    steps.push({ label: "Git branch", outcome: "removed" });
  } catch {
    steps.push({ label: "Git branch", outcome: "failed", note: `The folder is gone but git couldn't delete the branch. Delete it yourself with: git branch -D ${demo.branch}` });
    return { steps, ok: false };
  }
  // The opportunity folder that held the demo, if that leaves it empty. rmdir refuses a folder with anything in it.
  try {
    const parent = path.dirname(demo.path);
    const root = path.resolve(process.cwd(), "..");
    if (parent.startsWith(root + path.sep) && path.resolve(parent) !== path.resolve(baseDir)) await rmdir(parent);
  } catch {
    // not empty, or not ours to remove: leave it
  }
  return { steps, ok: true };
}

export async function removeDemo(branch: string, selection: RemovalSelection, confirmation: unknown, options: { baseDir?: string } = {}): Promise<RemovalResult> {
  const baseDir = options.baseDir ?? baseCodePath();
  const demo = await getDemo(branch, baseDir);
  if (!demo) return failed("That demo wasn't found. Refresh the page.");
  if (confirmation !== demo.branch) return failed("The name you typed doesn't match the branch. Nothing was removed.");
  if (!selection.local && !selection.application && !selection.startPage && !selection.assetFolder) return failed("Tick at least one thing to remove.");
  if (busy.has(demo.branch)) return failed("A removal for this demo is already running.");
  busy.add(demo.branch);

  try {
    const plan = await buildRemovalPlan(demo.branch, baseDir);
    if (plan.state !== "ok") return failed("That demo wasn't found. Refresh the page.");

    // Refuse the whole request, before anything is deleted, if any ticked part can't be removed.
    const problems: string[] = [];
    for (const key of ["application", "startPage", "assetFolder"] as const) {
      const part = plan[key];
      if (selection[key] && (part.state === "protected" || part.state === "unavailable")) problems.push(`${part.label}: ${part.detail ?? "it can't be removed here."}`);
    }
    if (selection.local && plan.local.state === "blocked") problems.push(...plan.local.reasons);
    if (problems.length) return failed("Nothing was removed, because some of what you ticked can't be removed right now.", { problems });

    const steps: RemovalStep[] = [];
    const cmsParts = (["application", "startPage", "assetFolder"] as const).filter((key) => selection[key]);

    // CMS first: it needs the credentials in the demo's .env, which go away with the folder.
    let stopped = false;
    if (cmsParts.some((key) => plan[key].state === "will-delete")) {
      const opened = await openSession(demo);
      if ("failure" in opened) return failed("Couldn't sign in to the CMS, so nothing was removed.");
      for (const key of cmsParts) {
        const part = plan[key];
        if (stopped) {
          steps.push({ label: part.label, outcome: "skipped" });
          continue;
        }
        if (part.state === "missing" || !part.key) {
          steps.push({ label: part.label, outcome: "already-gone", note: part.detail ?? undefined });
          continue;
        }
        try {
          const outcome = await cmsDelete(opened.session, key === "application" ? `/v1/applications/${part.key}` : `/v1/content/${part.key}`, key !== "application");
          steps.push({ label: part.label, outcome });
        } catch (error) {
          steps.push({ label: part.label, outcome: "failed", note: deleteNote(error) });
          stopped = true;
        }
      }
    } else {
      for (const key of cmsParts) steps.push({ label: plan[key].label, outcome: "already-gone", note: plan[key].detail ?? undefined });
    }

    let localRemoved = false;
    if (selection.local) {
      if (stopped) steps.push({ label: "Local folder", outcome: "skipped" }, { label: "Git branch", outcome: "skipped" });
      else {
        const local = await removeLocal(demo, baseDir);
        steps.push(...local.steps);
        localRemoved = local.steps.some((s) => s.label === "Local folder" && s.outcome === "removed");
      }
    }

    const ok = steps.every((s) => s.outcome === "removed" || s.outcome === "already-gone");
    return { ok, message: ok ? "Done." : "Some of it was removed, and the rest wasn't. See below. Nothing else was touched.", steps, localRemoved };
  } finally {
    busy.delete(demo.branch);
  }
}
