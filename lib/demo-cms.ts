/**
 * Looks things up in the CMS for a demo, using the demo's own API credentials: its application
 * (Settings → Applications) and its asset folder. Read only: nothing here ever changes the CMS.
 *
 * Safety:
 *  - The demo is picked by its branch from git's list, and the application key is made from the branch the
 *    way the base code's site:new does it (lower case, letters and digits only), so a request can't ask for
 *    some other path on the CMS API.
 *  - The API credentials come from the demo's own .env and are only ever sent to an Optimizely address:
 *    https, no port, no login, and a host ending in .optimizely.com. Anything else is refused.
 *  - Nothing from the CMS's error replies, and none of the credentials, is passed on: failures turn into
 *    a few fixed messages.
 *  - Short timeout, and a limit on how much of a reply is read.
 */
import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { checkEnvValue, cleanPasted } from "./env-fields";

const DEFAULT_API = "https://api.cms.optimizely.com";
const MAX_ENV_BYTES = 64 * 1024;
const MAX_REPLY_CHARS = 256 * 1024;
const TIMEOUT_MS = 10_000;
const OPTIMIZELY_HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.optimizely\.com$/;

/** Why a lookup couldn't be done. Fixed cases only: nothing from the CMS's replies or the credentials is passed on. */
export type CmsFailure = { state: "no-credentials" } | { state: "denied" } | { state: "error"; reason: "address" | "unreachable" | "unexpected" };

export type CmsApplicationResult =
  | {
      state: "ok";
      appKey: string;
      displayName: string | null;
      hosts: { authority: string; type: string }[];
      /** The application's starting page (its entry point). `name` is null if the page couldn't be looked up. */
      startPage: { key: string; name: string | null; type: string | null; editUrl: string | null } | null;
      /** This application's settings page in the CMS, or null if the demo's CMS address isn't usable. */
      applicationUrl: string | null;
      json: string;
    }
  | { state: "not-found"; appKey: string }
  | CmsFailure;

export type CmsAssetFolderResult =
  | {
      state: "ok";
      key: string;
      name: string | null;
      /** True when the .env points at one of the CMS's own built-in folders (such as For All Applications), not a folder of the demo's own. */
      builtIn: boolean;
      parent: { key: string; name: string | null } | null;
      created: string | null;
      lastModified: string | null;
      lastModifiedBy: string | null;
      /** How many things are directly inside, and of which kind. `capped` means there are more than were counted. */
      total: number;
      capped: boolean;
      byType: { type: string; count: number }[];
      subfolders: { key: string; name: string | null }[];
    }
  | { state: "not-set" }
  | { state: "not-found"; key: string }
  | CmsFailure;

/** The application key the base code gives a demo: its branch, lower case, letters and digits only. */
export function applicationKeyFor(branch: string): string {
  return branch.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export async function readDemoSettings(dir: string, keys: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try {
    const file = path.join(dir, ".env");
    const info = await lstat(file);
    if (!info.isFile() || info.size > MAX_ENV_BYTES) return out;
    for (const line of (await readFile(file, "utf8")).split(/\r?\n/)) {
      for (const key of keys) if (line.startsWith(`${key}=`)) out[key] = cleanPasted(line.slice(key.length + 1));
    }
  } catch {
    // no readable .env: treated as "no credentials"
  }
  return out;
}

/** The API address to use: the default, or the demo's own if it is a plain Optimizely https address. Null if it isn't. */
function apiBase(configured: string | undefined): string | null {
  if (!configured) return DEFAULT_API;
  try {
    const url = new URL(configured);
    if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
    return OPTIMIZELY_HOST.test(url.hostname.toLowerCase()) ? `https://${url.hostname.toLowerCase()}` : null;
  } catch {
    return null;
  }
}

async function readJson(response: Response): Promise<unknown> {
  const text = (await response.text()).slice(0, MAX_REPLY_CHARS);
  return JSON.parse(text);
}

/**
 * fetch, trying again a couple of times (with a short wait) when the CMS says "too many requests" or has a
 * hiccup, the way the base code's own CMS client does. Only used for requests that are safe to repeat.
 */
async function fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const reply = await fetch(url, init);
    if ((reply.status !== 429 && reply.status < 500) || attempt >= 2) return reply;
    const wait = Number(reply.headers.get("retry-after"));
    await new Promise((resolve) => setTimeout(resolve, Math.min(Number.isFinite(wait) && wait > 0 ? wait * 1000 : 800 * 2 ** attempt, 5_000)));
  }
}

export class CmsStatusError extends Error {
  readonly status: number;
  constructor(status: number) {
    super("The CMS answered with an error status.");
    this.status = status;
  }
}

export type Session = { base: string; token: string; env: Record<string, string> };
const SETTINGS = ["OPTIMIZELY_CMS_CLIENT_ID", "OPTIMIZELY_CMS_CLIENT_SECRET", "OPTIMIZELY_CMS_API_URL", "OPTIMIZELY_CMS_URL", "ASSET_BASE_FOLDER_ID", "HOME_PAGE_CONTENT_ID"];

export function failureFrom(error: unknown): CmsFailure {
  if (error instanceof CmsStatusError) return error.status === 401 || error.status === 403 ? { state: "denied" } : { state: "error", reason: "unreachable" };
  // Parsing problems are "unexpected"; timeouts, refused connections and the like are "unreachable". Never the error text.
  return { state: "error", reason: error instanceof SyntaxError ? "unexpected" : "unreachable" };
}

/** Reads the demo's credentials and signs in to the CMS API. */
export async function openSession(demo: { path: string; broken: boolean }): Promise<{ session: Session } | { failure: CmsFailure }> {
  if (demo.broken) return { failure: { state: "error", reason: "unexpected" } };
  return openSessionWithEnv(await readDemoSettings(demo.path, SETTINGS));
}

/** Signs in with settings that are already read (the caller has cleaned the values). Same address rules apply: only Optimizely hosts. */
export async function openSessionWithEnv(env: Record<string, string>): Promise<{ session: Session } | { failure: CmsFailure }> {
  const clientId = env.OPTIMIZELY_CMS_CLIENT_ID;
  const clientSecret = env.OPTIMIZELY_CMS_CLIENT_SECRET;
  if (!clientId || !clientSecret) return { failure: { state: "no-credentials" } };
  const base = apiBase(env.OPTIMIZELY_CMS_API_URL);
  if (!base) return { failure: { state: "error", reason: "address" } };

  try {
    const reply = await fetchWithRetry(`${base}/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret }),
      cache: "no-store",
      redirect: "error", // the credentials only go where we sent them
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (reply.status === 400 || reply.status === 401 || reply.status === 403) return { failure: { state: "denied" } };
    if (!reply.ok) return { failure: { state: "error", reason: "unreachable" } };
    const token = ((await readJson(reply)) as { access_token?: unknown })?.access_token;
    if (typeof token !== "string" || !token) return { failure: { state: "error", reason: "unexpected" } };
    return { session: { base, token, env } };
  } catch (error) {
    return { failure: failureFrom(error) };
  }
}

/** One read-only request to the CMS API. Throws CmsStatusError for any answer that isn't a success. */
export async function cmsGet(session: Session, pathAndQuery: string): Promise<unknown> {
  const reply = await fetchWithRetry(`${session.base}${pathAndQuery}`, {
    headers: { authorization: `Bearer ${session.token}`, accept: "application/json" },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!reply.ok) throw new CmsStatusError(reply.status);
  return readJson(reply);
}

/**
 * One DELETE request. Only ever used by demo-remove.ts, which has checked the key and the person's confirmation.
 * `permanent` asks the CMS to delete for good instead of moving the item to its trash (content only).
 * Returns "removed", or "already-gone" if the CMS says it doesn't exist. Anything else throws CmsStatusError.
 */
export async function cmsDelete(session: Session, pathAndQuery: string, permanent: boolean): Promise<"removed" | "already-gone"> {
  const reply = await fetch(`${session.base}${pathAndQuery}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${session.token}`, accept: "application/json", ...(permanent ? { "cms-permanent-delete": "true" } : {}) },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(60_000), // deleting a whole site's pages can take a while
  });
  if (reply.status === 404) return "already-gone";
  if (!reply.ok) throw new CmsStatusError(reply.status);
  return "removed";
}

const text = (value: unknown, max: number) => (typeof value === "string" && value ? value.slice(0, max) : null);

/**
 * The CMS's own built-in items. Their keys are the same on every instance and they have no versions, so the API
 * has no name for them: these are the names the CMS editor shows.
 */
export const BUILT_IN_NAMES: Record<string, string> = {
  "43f936c99b234ea397b261c538ad07c9": "Root",
  e56f85d0e8334e02976a2d11fe4d598c: "For All Applications",
};

/**
 * An item's name lives on its versions, not on the item itself: take the published one, else the newest.
 * Built-in items have no versions, so they get the name the CMS editor shows. Null if it can't be read.
 * `key` must already be 32 hex characters.
 */
export async function nameOf(session: Session, key: string, locale?: string | null): Promise<string | null> {
  const builtIn = BUILT_IN_NAMES[key] ?? null;
  try {
    const query = new URLSearchParams({ ...(locale ? { locales: locale } : {}), pageSize: "20" });
    const versions = (await cmsGet(session, `/v1/content/${key}/versions?${query}`)) as {
      items?: { displayName?: unknown; status?: unknown; version?: unknown }[];
    } | null;
    const items = Array.isArray(versions?.items) ? versions.items : [];
    const best = items.find((v) => v.status === "published") ?? [...items].sort((a, b) => Number(b.version) - Number(a.version))[0];
    return text(best?.displayName, 200) ?? builtIn;
  } catch {
    return builtIn;
  }
}

/** The demo's CMS address (https, an .optimizely.com host) without a trailing slash, or null if it doesn't pass the check made when it was saved. */
function cmsOrigin(cmsAddress: string | undefined): string | null {
  const checked = cmsAddress ? checkEnvValue("OPTIMIZELY_CMS_URL", cmsAddress) : null;
  return checked && "value" in checked ? checked.value.replace(/\/$/, "") : null;
}

/** The CMS's Export Data tool, for taking a copy of the CMS content before anything is removed. Null if the demo's CMS address isn't usable. */
export async function cmsExportUrl(demo: { path: string; broken: boolean }): Promise<string | null> {
  if (demo.broken) return null;
  const origin = cmsOrigin((await readDemoSettings(demo.path, ["OPTIMIZELY_CMS_URL"])).OPTIMIZELY_CMS_URL);
  return origin && `${origin}/ui/Settings/default#/Tools/ExportData`;
}

/**
 * Where the CMS editor opens a page: the demo's own CMS address plus the page key. The address has to pass
 * the same check as when it was saved (https, an .optimizely.com host), otherwise there is no link.
 */
export function editorUrl(cmsAddress: string | undefined, pageKey: string): string | null {
  const origin = cmsOrigin(cmsAddress);
  return origin && /^[0-9a-f]{32}$/.test(pageKey) ? `${origin}/ui/cms#context=epi.cms.contentdata:///${pageKey}` : null;
}

/**
 * The entry point looks like `cms://content/<32 hex>`. Only that exact shape is followed, so what the CMS
 * says can't steer the request anywhere else. If the name can't be read, the key is still shown.
 */
async function lookUpStartPage(session: Session, entryPoint: unknown): Promise<{ key: string; name: string | null; type: string | null } | null> {
  const match = typeof entryPoint === "string" ? /^cms:\/\/content\/([0-9a-f]{32})$/i.exec(entryPoint) : null;
  if (!match) return null;
  const key = match[1].toLowerCase();
  let type: string | null = null;
  let locale: string | null = null;
  try {
    const page = (await cmsGet(session, `/v1/content/${key}`)) as { contentType?: unknown; primaryLocale?: unknown } | null;
    type = text(page?.contentType, 100);
    locale = text(page?.primaryLocale, 20);
  } catch {
    // keep what was found; the key is always shown
  }
  return { key, name: await nameOf(session, key, locale), type };
}

export async function getCmsApplication(demo: { path: string; branch: string; broken: boolean }, settings?: Record<string, string>): Promise<CmsApplicationResult> {
  const appKey = applicationKeyFor(demo.branch);
  if (!/^[a-z0-9]+$/.test(appKey)) return { state: "error", reason: "unexpected" };
  // `settings`: credentials from a file the person chose, for a branch that has no folder (and so no .env) yet.
  const opened = settings ? await openSessionWithEnv(settings) : await openSession(demo);
  if ("failure" in opened) return opened.failure;
  const { session } = opened;

  try {
    let app: Record<string, unknown> | null;
    try {
      app = (await cmsGet(session, `/v1/applications/${appKey}`)) as Record<string, unknown> | null;
    } catch (error) {
      if (error instanceof CmsStatusError && error.status === 404) return { state: "not-found", appKey };
      throw error;
    }
    if (!app || typeof app !== "object" || Array.isArray(app)) return { state: "error", reason: "unexpected" };
    const hosts = Array.isArray(app.hosts)
      ? app.hosts.flatMap((h: unknown) => {
          const host = h as { authority?: unknown; type?: unknown } | null;
          return typeof host?.authority === "string" ? [{ authority: host.authority, type: typeof host.type === "string" ? host.type : "" }] : [];
        })
      : [];
    const origin = cmsOrigin(session.env.OPTIMIZELY_CMS_URL);
    const found = await lookUpStartPage(session, app.entryPoint);
    const startPage = found && { ...found, editUrl: editorUrl(session.env.OPTIMIZELY_CMS_URL, found.key) };
    return {
      state: "ok",
      appKey,
      displayName: typeof app.displayName === "string" ? app.displayName : null,
      hosts,
      startPage,
      applicationUrl: origin && `${origin}/ui/Settings/default#/Applications/edit-application/${appKey}/settings`, // appKey is letters and digits only
      json: JSON.stringify(app, null, 2),
    };
  } catch (error) {
    return failureFrom(error);
  }
}

const MAX_COUNTED = 500; // five pages of a hundred
const MAX_SUBFOLDER_NAMES = 12;

/**
 * The demo's asset folder (ASSET_BASE_FOLDER_ID in its .env): its name, where it sits, when it changed, and what is
 * directly inside it. Only the folder named in the demo's own .env is looked at, and only as 32 hex characters.
 */
export async function getCmsAssetFolder(demo: { path: string; broken: boolean }): Promise<CmsAssetFolderResult> {
  const opened = await openSession(demo);
  if ("failure" in opened) return opened.failure;
  const { session } = opened;

  const key = (session.env.ASSET_BASE_FOLDER_ID ?? "").replace(/-/g, "").toLowerCase();
  if (!key) return { state: "not-set" };
  if (!/^[0-9a-f]{32}$/.test(key)) return { state: "error", reason: "unexpected" };

  try {
    let folder: { container?: unknown; created?: unknown; lastModified?: unknown; lastModifiedBy?: unknown } | null;
    try {
      folder = (await cmsGet(session, `/v1/content/${key}`)) as typeof folder;
    } catch (error) {
      if (error instanceof CmsStatusError && error.status === 404) return { state: "not-found", key };
      throw error;
    }

    // What's directly inside, counted by kind.
    const counts = new Map<string, number>();
    const folderKeys: string[] = [];
    let total = 0;
    let capped = false;
    for (let pageIndex = 0; pageIndex < MAX_COUNTED / 100; pageIndex++) {
      const page = (await cmsGet(session, `/v1/content/${key}/items?${new URLSearchParams({ pageIndex: String(pageIndex), pageSize: "100" })}`)) as {
        items?: { key?: unknown; contentType?: unknown }[];
        totalCount?: unknown;
      } | null;
      const items = Array.isArray(page?.items) ? page.items : [];
      for (const item of items) {
        const type = text(item?.contentType, 100) ?? "Unknown";
        counts.set(type, (counts.get(type) ?? 0) + 1);
        if (type === "SysContentFolder" && typeof item.key === "string" && /^[0-9a-f]{32}$/i.test(item.key)) folderKeys.push(item.key.toLowerCase());
      }
      total += items.length;
      if (items.length < 100 || (typeof page?.totalCount === "number" && total >= page.totalCount)) break;
      if (total >= MAX_COUNTED) capped = true;
    }

    const parentKey = typeof folder?.container === "string" && /^[0-9a-f]{32}$/i.test(folder.container) ? folder.container.toLowerCase() : null;
    const [name, parentName, subfolders] = await Promise.all([
      nameOf(session, key),
      parentKey ? nameOf(session, parentKey) : Promise.resolve(null),
      Promise.all(folderKeys.slice(0, MAX_SUBFOLDER_NAMES).map(async (k) => ({ key: k, name: await nameOf(session, k) }))),
    ]);

    return {
      state: "ok",
      key,
      name,
      builtIn: Object.hasOwn(BUILT_IN_NAMES, key),
      parent: parentKey ? { key: parentKey, name: parentName } : null,
      created: text(folder?.created, 40),
      lastModified: text(folder?.lastModified, 40),
      lastModifiedBy: text(folder?.lastModifiedBy, 100),
      total,
      capped,
      byType: [...counts].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count || a.type.localeCompare(b.type)),
      subfolders,
    };
  } catch (error) {
    return failureFrom(error);
  }
}
