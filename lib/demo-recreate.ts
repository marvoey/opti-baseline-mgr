/**
 * Recreating a demo's folder for a branch that already exists (in git, and in the CMS).
 *
 * It does by program what you would do by hand: make the folder (a git worktree of the base code) on that branch,
 * then write a .env the way the base code's site:new does, taking the shared settings from another demo.
 * It never writes to the CMS and never creates a branch of its own (a branch that only exists on GitHub gets a
 * local copy, which is what git worktree does for it).
 *
 * Safety, in the same spirit as demo-remove.ts and jobs.ts:
 *  - The branch must be exactly one of git's own branches that has no demo folder yet, and must pass the same
 *    strict name rules as a new demo (so nothing can start with "-", and it makes a plain folder name).
 *  - The settings come from a .env file the person picks with the computer's file dialog (see env-picker.ts). The server
 *    remembers the choice, so a request never names a path. The file is read as plain text, limited in size, and only
 *    ever used to fill a new .env: it is never run, logged or shown.
 *  - The new folder is always <folder that holds the base code>/<opportunity>/opti-baseline-<branch>, and must not exist.
 *  - Nothing is created unless the very same values were just previewed.
 *  - The .env is written as a new private file (never over an existing one). Values are never logged or sent to the
 *    page: the preview only lists the names of settings.
 *  - If something fails after the folder was made, that folder (and the local branch, if this run made it) is removed again.
 */
import { createHash, randomBytes } from "node:crypto";
import { lstat, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { baseCodePath, cleanPasted, git, readEnvPort } from "./base-repo";
import { getCmsApplication } from "./demo-cms";
import { checkDemoValue, sameRecreate, type RecreateErrors, type RecreateInput } from "./demo-fields";
import { infoIn, pickedEnvPath, readPickedEnv } from "./env-picker";
import { listDemos, type Demo } from "./demos";
import { portInUse } from "./jobs";

const MAX_ENV_VALUE = 2000;
const PREVIEW_VALID_MS = 15 * 60_000;
const GIT_TIMEOUT_MS = 5 * 60_000; // checking out a big project can take a while

// Settings that belong to ONE site. Never copied from the source demo (same list as the base code's site:new).
const SITE_SPECIFIC_KEYS = new Set([
  "SITE_BRANCH", "SITE_PREFIX", "SITE_NAME", "PORT", "DEPLOYED_URL", "HOME_PAGE_CONTENT_ID",
  "ASSET_BASE_FOLDER_ID", "MARK_TOOLS_NAME_PREFIX", "MARK_TOOLS_TOKEN", "ADMIN_PASSWORD", "BASE_URL", "DEV_HOSTS",
]);
const REGENERATED = ["MARK_TOOLS_TOKEN", "ADMIN_PASSWORD"];

export type RecreatableBranch = { branch: string; where: "this computer" | "GitHub" };

/** What the preview shows. Names of settings only, never their values. */
export type RecreateSummary = {
  branch: string;
  folder: string;
  where: "this computer" | "GitHub";
  /** The site name that was entered, the prefix and the opportunity folder (from the chosen file, or typed in when it can't say). */
  siteName: string;
  prefix: string;
  opp: string;
  oppFrom: "the location of the file" | "what you entered";
  port: number;
  portNote: string;
  /** Shared settings taken from the chosen .env file. */
  copied: string[];
  /** Settings that are new for this demo. */
  added: string[];
  /** Secrets that get a fresh random value. */
  regenerated: string[];
};
export type RecreateResult = {
  ok: boolean;
  message: string;
  errors?: RecreateErrors;
  problems?: string[];
  summary?: RecreateSummary;
  /** The new demo's branch once its folder and .env exist, so the caller can go on to install its packages. */
  createdBranch?: string;
};

type Plan = { input: RecreateInput; dir: string; fromRemote: boolean; source: Map<string, string>; port: number; fileHash: string; summary: RecreateSummary };
type PlanResult = { ok: true; plan: Plan } | { ok: false; result: RecreateResult };

// ───────────────────────── Which branches can be recreated ─────────────────────────

/** Branches of the base code that have no demo folder yet and can be made into one. Also the server's allow-list. */
export async function listRecreatableBranches(baseDir: string = baseCodePath()): Promise<RecreatableBranch[]> {
  let out = "";
  try {
    out = await git(["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes/origin"], baseDir);
  } catch {
    return [];
  }
  const taken = new Set((await listDemos(baseDir)).map((d) => d.branch)); // a demo whose folder is gone still holds its branch
  const local = new Set<string>();
  const remote = new Set<string>();
  for (const ref of out.split("\n")) {
    if (ref.startsWith("refs/heads/")) local.add(ref.slice(11));
    else if (ref.startsWith("refs/remotes/origin/")) remote.add(ref.slice(20));
  }
  const names = new Set([...local, ...remote]);
  const found: RecreatableBranch[] = [];
  for (const branch of names) {
    if (taken.has(branch) || !("value" in checkDemoValue("branch", branch))) continue;
    found.push({ branch, where: local.has(branch) ? "this computer" : "GitHub" });
  }
  return found.sort((a, b) => a.branch.localeCompare(b.branch));
}

// ───────────────────────── The .env ─────────────────────────

/** The KEY=value lines of a .env's text. Null if it doesn't look like a settings file (binary, or a value that's far too long). */
function parseEnvText(text: string): Map<string, string> | null {
  if (text.includes("\u0000")) return null;
  const out = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Z_][A-Z0-9_]*)=(.*)$/.exec(line);
    if (!m) continue;
    if (m[2].length > MAX_ENV_VALUE) return null;
    if (!out.has(m[1])) out.set(m[1], m[2]);
  }
  return out;
}

// The same keys the base code's site:new derives from the branch, so they match the CMS objects that already exist.
const deterministicKey = (...parts: string[]) => createHash("sha1").update(parts.join("::")).digest("hex").slice(0, 32);

function siteValues(input: RecreateInput, port: number): Map<string, string> {
  return new Map([
    ["SITE_BRANCH", input.branch],
    ["SITE_PREFIX", input.prefix],
    ["SITE_NAME", JSON.stringify(input.name)],
    ["PORT", String(port)],
    ["DEPLOYED_URL", `http://localhost:${port}`],
    ["HOME_PAGE_CONTENT_ID", deterministicKey("site-start", input.branch)],
    ["ASSET_BASE_FOLDER_ID", deterministicKey("site-assets", input.branch)],
    ["MARK_TOOLS_NAME_PREFIX", input.branch],
    ["MARK_TOOLS_TOKEN", randomBytes(32).toString("base64url")],
    ["ADMIN_PASSWORD", randomBytes(18).toString("base64url")],
  ]);
}

/** The text of the new .env: the same layout site:new writes. `example` is the new folder's .env.example (or empty). */
function buildEnv(example: string, source: Map<string, string>, site: Map<string, string>): string {
  const header = ["SITE_BRANCH", "SITE_PREFIX", "SITE_NAME"];
  const written = new Set<string>();
  const body = example
    .split(/\r?\n/)
    .map((line) => {
      const m = /^([A-Z_][A-Z0-9_]*)=(.*)$/.exec(line);
      if (!m) return line;
      const key = m[1];
      written.add(key);
      if (header.includes(key)) return null; // written once, at the top
      if (site.has(key)) return `${key}=${site.get(key)}`;
      if (source.has(key) && !SITE_SPECIFIC_KEYS.has(key)) return `${key}=${source.get(key)}`;
      return line;
    })
    .filter((line): line is string => line !== null);
  const extra = [...source.entries()].filter(([key]) => !written.has(key) && !SITE_SPECIFIC_KEYS.has(key));
  const missing = [...site.keys()].filter((key) => !written.has(key) && !header.includes(key));
  return (
    [
      "# Written by the demo manager (recreated from an existing branch). This file belongs to ONE site replica (gitignored).",
      "# --- Site identity (the scripts refuse to run when SITE_BRANCH != the checked-out branch) ---",
      ...header.map((key) => `${key}=${site.get(key)}`),
      "",
      ...body,
      ...(extra.length ? ["", "# --- Copied from the .env file you chose (shared credentials) ---", ...extra.map(([k, v]) => `${k}=${v}`)] : []),
      ...(missing.length ? ["", "# --- Site values ---", ...missing.map((key) => `${key}=${site.get(key)}`)] : []),
    ]
      .join("\n")
      .replace(/\n*$/, "\n")
  );
}

// ───────────────────────── The plan ─────────────────────────

async function pickPort(branch: string, source: Map<string, string>, demos: Demo[]): Promise<{ port: number; note: string } | { problem: string }> {
  const used = new Set<number>(demos.flatMap((d) => (d.port ? [d.port] : [])));
  try {
    used.add(await readEnvPort());
  } catch {
    // the base code's own port is just one more to avoid
  }

  // The CMS application of this branch already has a localhost address registered. The .env must follow it.
  let why = "The CMS couldn't be checked, so a free port was chosen. Make sure it matches the localhost address of this demo's CMS application.";
  // Only the four settings the lookup needs are handed over, cleaned the same way as when they're read from a demo.
  const credentials: Record<string, string> = {};
  for (const key of ["OPTIMIZELY_CMS_CLIENT_ID", "OPTIMIZELY_CMS_CLIENT_SECRET", "OPTIMIZELY_CMS_API_URL", "OPTIMIZELY_CMS_URL"]) {
    const value = source.get(key);
    if (value !== undefined) credentials[key] = cleanPasted(value);
  }
  const app = await getCmsApplication({ path: "", branch, broken: false }, credentials);
  if (app.state === "ok") {
    const port = app.hosts.map((h) => /^localhost:(\d{4,5})$/.exec(h.authority)).find((m) => m)?.[1];
    if (port) {
      const n = Number(port);
      if (n < 1024 || n > 65535) return { problem: "The CMS application for this branch uses a port that can't be used here." };
      if (used.has(n) || (await portInUse(n))) return { problem: `Port ${n} (the localhost address of this demo's CMS application) is already used by another demo or program.` };
      return { port: n, note: `The CMS application for this branch already uses http://localhost:${n}, so the demo keeps it.` };
    }
    why = "The CMS application for this branch has no localhost address, so a free port was chosen. Add it as a host in the CMS application.";
  } else if (app.state === "not-found") {
    why = "The CMS has no application for this branch, so a free port was chosen. Use the same port for the localhost address in the CMS application.";
  }
  for (let port = 3004; port < 3200; port++) {
    if (!used.has(port) && !(await portInUse(port))) return { port, note: why };
  }
  return { problem: "No free port was found." };
}

async function plan(raw: Record<string, unknown>): Promise<PlanResult> {
  const fail = (errors: RecreateErrors): PlanResult => ({ ok: false, result: { ok: false, message: "Check the highlighted boxes.", errors } });
  const checkedBranch = checkDemoValue("branch", raw.branch);
  if ("error" in checkedBranch) return fail({ branch: checkedBranch.error });

  const baseDir = baseCodePath();
  const branch = (await listRecreatableBranches(baseDir)).find((b) => b.branch === checkedBranch.value);
  if (!branch) return fail({ branch: "That branch isn't available. It may already have a folder. Refresh the page and pick again." });
  const demos = await listDemos(baseDir);
  const chosenFile = await readPickedEnv(); // the file chosen with the file dialog, read afresh
  if ("error" in chosenFile) return fail({ envFile: chosenFile.error });
  const envText = chosenFile.text;
  const source = parseEnvText(envText);
  if (!source) return fail({ envFile: "That doesn't look like a .env settings file." });

  // The file says what it can (SITE_PREFIX, and where it sits for the opportunity folder). What it can't say has to be typed in.
  // Everything is held to the same rules as a new demo.
  const file = pickedEnvPath() ?? "";
  const info = infoIn(envText, file);
  const name = checkDemoValue("name", raw.name);
  if ("error" in name) return fail({ name: name.error });
  const prefix = checkDemoValue("prefix", info.prefix || raw.prefix);
  if ("error" in prefix) return fail({ prefix: info.prefix ? prefix.error : `The file has no usable SITE_PREFIX, so enter one. ${prefix.error}` });
  const opp = checkDemoValue("opp", info.opp || raw.opp);
  if ("error" in opp) return fail({ opp: opp.error });
  const input: RecreateInput = { branch: checkedBranch.value, name: name.value, prefix: prefix.value, opp: opp.value };

  const problems: string[] = [];
  // The folder that holds the base code is not an opportunity folder.
  const root = path.resolve(process.cwd(), "..");
  if (input.opp === path.basename(path.dirname(baseDir))) problems.push(`"${input.opp}" is the folder the base code lives in, so it can't hold a demo.`);
  const dir = path.join(root, input.opp, `opti-baseline-${input.branch}`);
  if (path.relative(root, dir).startsWith("..") || path.isAbsolute(path.relative(root, dir))) problems.push("The folder for this demo isn't allowed.");
  try {
    await lstat(dir);
    problems.push("The folder for this demo already exists. Remove it first.");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") problems.push("The folder for this demo can't be checked.");
  }
  if (![...source.keys()].some((k) => !SITE_SPECIFIC_KEYS.has(k))) problems.push("The file you chose has no shared settings to copy.");

  const picked = problems.length ? null : await pickPort(input.branch, source, demos);
  if (picked && "problem" in picked) problems.push(picked.problem);
  if (problems.length || !picked || "problem" in picked) {
    return { ok: false, result: { ok: false, message: "This can't be created yet. Nothing was changed.", problems } };
  }

  const site = siteValues(input, picked.port);
  const copied = [...source.keys()].filter((k) => !SITE_SPECIFIC_KEYS.has(k));
  const summary: RecreateSummary = {
    branch: input.branch,
    folder: dir,
    where: branch.where,
    siteName: input.name,
    prefix: input.prefix,
    opp: input.opp,
    oppFrom: info.opp ? "the location of the file" : "what you entered",
    port: picked.port,
    portNote: picked.note,
    copied,
    added: [...site.keys()].filter((k) => !REGENERATED.includes(k)),
    regenerated: REGENERATED,
  };
  return { ok: true, plan: { input, dir, fromRemote: branch.where === "GitHub", source, port: picked.port, fileHash: createHash("sha256").update(envText).digest("hex"), summary } };
}

// ───────────────────────── Doing it ─────────────────────────

// Kept on globalThis so a hot reload in development doesn't lose the preview.
const g = globalThis as unknown as { __demoMgrRecreate?: { previewed?: { input: RecreateInput; fileHash: string; at: number }; running?: boolean } };
const state = (g.__demoMgrRecreate ??= {});

/** Shows what would be created. Changes nothing, and remembers the values so only they can be created next. */
export async function previewRecreate(raw: Record<string, unknown>): Promise<RecreateResult> {
  const made = await plan(raw);
  if (!made.ok) return made.result;
  state.previewed = { input: made.plan.input, fileHash: made.plan.fileHash, at: Date.now() };
  return { ok: true, message: "Ready to go. Nothing has been created yet.", summary: made.plan.summary };
}

/** Makes the folder on the branch and writes the .env. Only for values that were just previewed. */
export async function createRecreate(raw: Record<string, unknown>): Promise<RecreateResult> {
  if (state.running) return { ok: false, message: "Another demo is being recreated right now. Wait for it to finish." };
  state.running = true;
  try {
    const made = await plan(raw);
    if (!made.ok) return made.result;
    const { input, dir, fromRemote, source, port, fileHash } = made.plan;
    const previewed = state.previewed;
    if (!previewed || !sameRecreate(previewed.input, input) || previewed.fileHash !== fileHash || Date.now() - previewed.at > PREVIEW_VALID_MS) {
      return { ok: false, message: "Preview this demo first. If you changed anything since the preview, preview again." };
    }

    const baseDir = baseCodePath();
    let madeFolder = false;
    try {
      await mkdir(path.dirname(dir), { recursive: true });
      // No shell, fixed arguments, and "--" so nothing after it can be read as an option.
      const args = fromRemote
        ? ["worktree", "add", "--no-track", "-b", input.branch, "--", dir, `origin/${input.branch}`]
        : ["worktree", "add", "--", dir, input.branch];
      await git(args, baseDir, GIT_TIMEOUT_MS);
      madeFolder = true;

      const example = await readFile(path.join(dir, ".env.example"), "utf8").catch(() => "");
      const text = buildEnv(example, source, siteValues(input, port));
      await writeFile(path.join(dir, ".env"), text, { flag: "wx", mode: 0o600 }); // wx: never over a file that's already there
    } catch {
      // Undo only what this run made. Errors from git are not passed on: they can quote paths.
      if (madeFolder) {
        await git(["worktree", "remove", "--force", "--", dir], baseDir, GIT_TIMEOUT_MS).catch(() => rm(dir, { recursive: true, force: true }));
        if (fromRemote) await git(["branch", "-D", "--", input.branch], baseDir).catch(() => {});
      }
      return { ok: false, message: "The demo's folder couldn't be created, so nothing was kept. Check that the base code is clean and that you can write to the folder." };
    }
    state.previewed = undefined; // one preview, one creation
    console.info("[demo-recreate] finished"); // never the names or values
    return { ok: true, message: "The folder and settings file are ready.", createdBranch: input.branch };
  } finally {
    state.running = false;
  }
}
