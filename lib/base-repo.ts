/**
 * The base code check.
 *
 * The manager needs one clean clone of the opti-baseline repo. It is expected in a folder named
 * `000-base-code` next to this app; if that folder isn't a clone of opti-baseline, the folders
 * beside the app are searched for one (see `findBaseCode`). Every demo is a git worktree of that clone.
 *
 * Server-only (it runs git and reads the disk). Nothing here takes input from a request:
 * the repo address, the folder and the branch are fixed constants, git runs without a
 * shell, and the clone never writes into a folder that already has files in it.
 */
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { lstat, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { ENV_FIELDS, cleanPasted, isFilledEnvValue, validateEnvValues, type EnvErrors, type EnvFieldKey, type EnvValues } from "./env-fields";

const run = promisify(execFile);
export { cleanPasted };

export const BASE_REPO = {
  folder: "000-base-code",
  branch: "main",
  webUrl: "https://github.com/marvoey/opti-baseline",
  cloneUrl: "https://github.com/marvoey/opti-baseline.git",
  // Lower case, no ".git" and no credentials: the form an origin address is reduced to before comparing.
  slug: "github.com/marvoey/opti-baseline",
} as const;

export type CheckState = "pass" | "fail" | "warn";
export type Check = { id: string; label: string; state: CheckState; detail: string };
export type BaseRepoStatus = {
  ok: boolean;
  /** The folder the base code is in (or, if it isn't found, where it will be cloned to). */
  path: string;
  /** True when the folder is missing or empty, so cloning into it is safe. */
  canClone: boolean;
  headline: string;
  checks: Check[];
};
export type CloneResult = { ok: boolean; message: string };
export type ActionResult = CloneResult;
export type EnvFormResult = CloneResult & { errors?: EnvErrors };
export type EnvStatus = {
  ok: boolean;
  path: string;
  /** True when .env is missing and can safely be created from the template. */
  canCreate: boolean;
  /** True when .env exists but some of the four values are empty, so those can be filled in. */
  canFill: boolean;
  /** True when .env exists and is safe to change (a normal file, no repeated settings, ignored by git). */
  editable: boolean;
  /** The values that still need pasting (all four when .env doesn't exist yet). Never the values themselves. */
  missing: EnvFieldKey[];
  headline: string;
  checks: Check[];
};

/** The default folder: `000-base-code` next to the folder this app runs from. Where a new clone goes. */
export function defaultBaseCodePath(): string {
  return path.resolve(process.cwd(), "..", BASE_REPO.folder);
}

// ───────────────────────── Finding the base code ─────────────────────────

const MAX_SEARCH_DEPTH = 4; // folders below the search root
const MAX_SEARCH_DIRS = 2_000; // folders looked at in one search, so a huge disk can't stall a page
const MAX_GIT_CONFIG_BYTES = 64 * 1024;

/** The `url` of `[remote "origin"]` in a repo's own `.git/config`, read as plain text. No git process is started. */
function readOriginUrl(gitDir: string): string | null {
  try {
    const file = path.join(gitDir, "config");
    if (!lstatSync(file).isFile() || lstatSync(file).size > MAX_GIT_CONFIG_BYTES) return null;
    let inOrigin = false;
    for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
      const line = raw.trim();
      if (line.startsWith("[")) {
        inOrigin = /^\[remote\s+"origin"\]$/i.test(line);
      } else if (inOrigin) {
        const match = /^url\s*=\s*(.+)$/i.exec(line);
        if (match) return match[1].trim();
      }
    }
  } catch {
    // unreadable: not a candidate
  }
  return null;
}

/**
 * True for a full clone of opti-baseline. `.git` must be a real folder, so a worktree (a demo, where `.git`
 * is a file) never counts, and lstat means a symlink can't stand in for it.
 */
function isBaseClone(dir: string): boolean {
  try {
    const dotGit = path.join(dir, ".git");
    if (!lstatSync(dotGit).isDirectory()) return false;
    const origin = readOriginUrl(dotGit);
    return origin !== null && normalizeRemote(origin) === BASE_REPO.slug;
  } catch {
    return false;
  }
}

/**
 * Looks for the base code clone: first at `<root>/000-base-code`, then in every folder and sub-folder
 * under `root` (shallowest first, A to Z within a level). Returns its path, or null if there isn't one.
 *
 * The search only ever reads folder names and `.git/config` files. It never follows symlinks, skips
 * hidden folders and `node_modules`, doesn't look inside any other git repo (so demos and other projects
 * are skipped whole), and stops after a fixed depth and number of folders.
 */
export function findBaseCode(root: string): string | null {
  const preferred = path.join(root, BASE_REPO.folder);
  if (isBaseClone(preferred)) return preferred;

  let level = [root];
  let looked = 0;
  for (let depth = 0; depth <= MAX_SEARCH_DEPTH && level.length > 0; depth++) {
    const next: string[] = [];
    for (const dir of level) {
      if (++looked > MAX_SEARCH_DIRS) return null;
      if (depth > 0 && isBaseClone(dir)) return dir;

      let children: string[];
      try {
        // withFileTypes reports a symlink as a link, not a folder, so isDirectory() skips them.
        children = readdirSync(dir, { withFileTypes: true })
          .filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules")
          .map((e) => e.name)
          .sort();
      } catch {
        continue; // no permission, or it vanished
      }
      for (const name of children) {
        const child = path.join(dir, name);
        // A folder that is some other git repo is not searched inside.
        if (!hasGitEntry(child)) next.push(child);
        else if (isBaseClone(child)) return child;
      }
    }
    level = next;
  }
  return null;
}

function hasGitEntry(dir: string): boolean {
  try {
    lstatSync(path.join(dir, ".git"));
    return true;
  } catch {
    return false;
  }
}

// Remember the answer so a page that asks several times doesn't search the disk each time.
// A found clone is re-checked on every call (cheap); "not found" is only remembered briefly.
const NOT_FOUND_MS = 5_000;
let remembered: { root: string; found: string | null; at: number } | null = null;

/**
 * Where the base code is: `000-base-code` next to this app if it's there, otherwise the clone found
 * by searching the folders beside the app. If there is none, the default folder, which is where a new clone goes.
 */
export function baseCodePath(): string {
  const root = path.resolve(process.cwd(), "..");
  const preferred = path.join(root, BASE_REPO.folder);
  if (remembered?.root === root) {
    const { found, at } = remembered;
    // A remembered clone is still good if it's still a clone and nothing at the preferred spot has replaced it.
    const stillGood = found !== null ? isBaseClone(found) && (found === preferred || !isBaseClone(preferred)) : Date.now() - at < NOT_FOUND_MS;
    if (stillGood) return found ?? defaultBaseCodePath();
  }
  const found = findBaseCode(root);
  remembered = { root, found, at: Date.now() };
  return found ?? defaultBaseCodePath();
}

// Never prompt for credentials (the repo is public), never wait on a lock, and don't let a
// repository's own config start helper programs (fsmonitor) while we only want to read it.
const GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" };

export async function git(args: string[], cwd: string, timeout = 15_000): Promise<string> {
  const { stdout } = await run("git", ["-c", "core.fsmonitor=false", ...args], {
    cwd,
    env: GIT_ENV,
    timeout,
    maxBuffer: 1024 * 1024,
    windowsHide: true,
  });
  return stdout.trim();
}

/** Reduces an origin address to `host/owner/repo` so https and ssh forms compare equal. Drops any credentials. */
export function normalizeRemote(url: string): string {
  const trimmed = url.trim();
  // scp-style ssh address: git@github.com:owner/repo.git
  const scp = /^[\w.-]+@([\w.-]+):(.+)$/.exec(trimmed);
  const hostAndPath = scp ? `${scp[1]}/${scp[2]}` : trimmed.replace(/^[a-z+]+:\/\//i, "").replace(/^[^@/]*@/, "");
  return hostAndPath.replace(/\/+$/, "").replace(/\.git$/i, "").toLowerCase();
}

/** The origin address with any credentials removed, safe to show on screen. */
function displayRemote(url: string): string {
  return url.trim().replace(/^([a-z+]+:\/\/)[^@/]*@/i, "$1");
}

function summarize(checks: Check[], canClone: boolean, dir: string): BaseRepoStatus {
  const ok = checks.every((c) => c.state !== "fail");
  const missing = canClone && !ok;
  return {
    ok,
    path: dir,
    canClone,
    headline: ok ? "Your base code is ready" : missing ? "The base code isn't on this computer yet" : "The base code needs attention",
    checks,
  };
}

export async function getBaseRepoStatus(dir: string = baseCodePath()): Promise<BaseRepoStatus> {
  const checks: Check[] = [];

  try {
    await git(["--version"], process.cwd(), 5_000);
  } catch {
    checks.push({
      id: "git",
      label: "Git is installed",
      state: "fail",
      detail: "Git wasn't found on this computer. Install Git (Step 3 of the setup guide), then refresh this page.",
    });
    return summarize(checks, false, dir);
  }
  checks.push({ id: "git", label: "Git is installed", state: "pass", detail: "Git is ready to use." });

  // 1. Is the folder there?
  let entries: string[] | null = null;
  try {
    const info = await stat(dir);
    if (!info.isDirectory()) {
      checks.push({
        id: "folder",
        label: "The base code folder exists",
        state: "fail",
        detail: `There's a file named ${BASE_REPO.folder} where the folder should be. Rename or move it, then refresh.`,
      });
      return summarize(checks, false, dir);
    }
    entries = await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      checks.push({
        id: "folder",
        label: "The base code folder exists",
        state: "fail",
        detail: "The folder couldn't be read. Check that you have permission to open it, then refresh.",
      });
      return summarize(checks, false, dir);
    }
  }

  if (entries === null || entries.length === 0) {
    checks.push({
      id: "folder",
      label: "The base code folder exists",
      state: "fail",
      detail:
        entries === null
          ? `No clone of opti-baseline was found in ${BASE_REPO.folder} next to the manager, or in any folder beside it.`
          : "The folder exists but it's empty.",
    });
    return summarize(checks, true, dir);
  }
  checks.push({ id: "folder", label: "The base code folder exists", state: "pass", detail: path.basename(dir) === BASE_REPO.folder ? "Found next to the manager, where it belongs." : `Found in ${dir}.` });

  // 2. Is it a main clone? Look for .git in this very folder, so a git repo further up the tree can't fool the check.
  let dotGit: "dir" | "file" | "none" = "none";
  try {
    dotGit = (await stat(path.join(dir, ".git"))).isDirectory() ? "dir" : "file";
  } catch {
    // no .git here
  }
  if (dotGit !== "dir") {
    checks.push({
      id: "repo",
      label: "It's the main git clone",
      state: "fail",
      detail:
        dotGit === "file"
          ? "This folder is a worktree (a demo), not the main clone. The base code must be a full clone of opti-baseline."
          : "This folder has files in it, but it isn't a git clone. Move it away so the base code can be cloned here.",
    });
    return summarize(checks, false, dir);
  }
  checks.push({ id: "repo", label: "It's the main git clone", state: "pass", detail: "It's a full git clone, so demos can branch from it." });

  // 3. Right repository?
  try {
    const origin = await git(["remote", "get-url", "origin"], dir);
    if (normalizeRemote(origin) === BASE_REPO.slug) {
      checks.push({ id: "origin", label: "It's the opti-baseline repository", state: "pass", detail: displayRemote(origin) });
    } else {
      checks.push({
        id: "origin",
        label: "It's the opti-baseline repository",
        state: "fail",
        detail: `Its origin is ${displayRemote(origin)}, but it should be ${BASE_REPO.webUrl}.`,
      });
    }
  } catch {
    checks.push({
      id: "origin",
      label: "It's the opti-baseline repository",
      state: "fail",
      detail: `It has no origin address. It should point to ${BASE_REPO.webUrl}.`,
    });
  }

  // 4. On the main branch?
  try {
    const branch = await git(["branch", "--show-current"], dir);
    checks.push(
      branch === BASE_REPO.branch
        ? { id: "branch", label: `It's on the ${BASE_REPO.branch} branch`, state: "pass", detail: "The clean starting point is checked out." }
        : {
            id: "branch",
            label: `It's on the ${BASE_REPO.branch} branch`,
            state: "fail",
            detail: `It's on ${branch ? `the ${branch} branch` : "no branch"}. Switch it back with: git switch ${BASE_REPO.branch}`,
          },
    );
  } catch {
    checks.push({ id: "branch", label: `It's on the ${BASE_REPO.branch} branch`, state: "fail", detail: "The current branch couldn't be read." });
  }

  // 5. Clean? Only a warning: changes here would be copied into every new demo.
  try {
    const changes = await git(["status", "--porcelain"], dir);
    checks.push(
      changes === ""
        ? { id: "clean", label: "It has no unsaved changes", state: "pass", detail: "Nothing has been edited in it." }
        : {
            id: "clean",
            label: "It has no unsaved changes",
            state: "warn",
            detail: "Files in the base code have been changed. Nobody should edit it directly, so check before you create a demo.",
          },
    );
  } catch {
    checks.push({ id: "clean", label: "It has no unsaved changes", state: "warn", detail: "Its changes couldn't be read." });
  }

  return summarize(checks, false, dir);
}

// One clone at a time, however many times the button is pressed.
let cloning: Promise<CloneResult> | null = null;

/**
 * Clones opti-baseline into the base code folder. Refuses unless the folder is missing or empty.
 * `options` exists for tests only; the app never passes it.
 */
export function cloneBaseRepo(options: { dir?: string; url?: string } = {}): Promise<CloneResult> {
  cloning ??= doClone(options.dir ?? baseCodePath(), options.url ?? BASE_REPO.cloneUrl).finally(() => {
    cloning = null;
  });
  return cloning;
}

async function doClone(dir: string, url: string): Promise<CloneResult> {
  const status = await getBaseRepoStatus(dir);
  if (status.ok) return { ok: true, message: "The base code is already in place." };
  if (!status.canClone) {
    return { ok: false, message: "The folder already has something else in it, so nothing was cloned. Fix the items marked above first." };
  }

  try {
    // `--` keeps the address and folder from ever being read as options.
    await run("git", ["clone", "--branch", BASE_REPO.branch, "--", url, dir], {
      env: GIT_ENV,
      timeout: 5 * 60_000,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
    });
    return { ok: true, message: "Cloned. The base code is ready." };
  } catch (error) {
    const timedOut = (error as { killed?: boolean }).killed === true;
    return {
      ok: false,
      message: timedOut
        ? "The clone took too long and was stopped. Check your internet connection (some VPNs block GitHub) and try again."
        : "The clone didn't work. Check your internet connection (some VPNs block GitHub) and try again.",
    };
  }
}

// ───────────────────────── The .env settings file ─────────────────────────
//
// Step 9 of the setup guide: the base code comes with a template (.env.example). The manager makes
// `.env` from it with the four pasted values filled in (Step 10). The template already has the port
// and the two CMS content IDs. If `.env` already exists, only its empty values are filled in:
// anything already set is never changed.

const ENV_FILE = ".env";
const ENV_TEMPLATE = ".env.example";
const MAX_ENV_BYTES = 64 * 1024;
const ALL_KEYS: EnvFieldKey[] = ENV_FIELDS.map((f) => f.key);

/** Which of the four values are filled in. Reads the file but returns only yes/no, never a value. */
async function readFilled(envPath: string): Promise<{ missing: EnvFieldKey[]; repeated: EnvFieldKey[] }> {
  const lines = (await readFile(envPath, "utf8")).split(/\r?\n/);
  const missing: EnvFieldKey[] = [];
  const repeated: EnvFieldKey[] = [];
  for (const key of ALL_KEYS) {
    const hits = lines.filter((line) => line.startsWith(`${key}=`));
    if (hits.length > 1) repeated.push(key);
    if (hits.length !== 1 || !isFilledEnvValue(key, hits[0].slice(key.length + 1))) missing.push(key);
  }
  return { missing, repeated };
}

export async function getEnvStatus(dir: string = baseCodePath()): Promise<EnvStatus> {
  const envPath = path.join(dir, ENV_FILE);
  const checks: Check[] = [];
  const refuse = (headline: string): EnvStatus => ({ ok: false, path: envPath, canCreate: false, canFill: false, editable: false, missing: [], headline, checks });

  // lstat, not stat: a symlink called .env is not a settings file we should trust or replace.
  const existing = await lstat(envPath).catch(() => null);
  if (existing && (!existing.isFile() || existing.size > MAX_ENV_BYTES)) {
    checks.push({
      id: "env",
      label: "The .env file exists",
      state: "fail",
      detail: "Something named .env is in the base code folder, but it isn't a normal settings file. Move it away, then refresh.",
    });
    return refuse("The settings file needs attention");
  }
  checks.push(
    existing
      ? { id: "env", label: "The .env file exists", state: "pass", detail: "Found in the base code folder, next to package.json." }
      : { id: "env", label: "The .env file exists", state: "fail", detail: "There's no .env file in the base code folder yet." },
  );

  let missing: EnvFieldKey[] = ALL_KEYS;
  if (existing) {
    let repeated: EnvFieldKey[] = [];
    try {
      ({ missing, repeated } = await readFilled(envPath));
    } catch {
      checks.push({ id: "read", label: "The .env file can be read", state: "fail", detail: "The file couldn't be read. Check that you have permission to open it." });
      return refuse("The settings file needs attention");
    }
    for (const { key, label } of ENV_FIELDS) {
      checks.push(
        repeated.includes(key)
          ? { id: key, label: `${label} is set once`, state: "fail", detail: "This setting appears more than once in the file. Remove the extra lines by hand, then refresh." }
          : missing.includes(key)
            ? { id: key, label: `${label} is set`, state: "fail", detail: "It's empty. Paste it in the form." }
            : { id: key, label: `${label} is set`, state: "pass", detail: "A value is in place." },
      );
    }
    if (repeated.length) return refuse("The settings file needs attention");
  }

  // Private keys live in this file, so git must be ignoring it.
  let ignored: boolean | null = null;
  try {
    await git(["check-ignore", "-q", "--", ENV_FILE], dir);
    ignored = true;
  } catch (error) {
    ignored = (error as { code?: unknown }).code === 1 ? false : null;
  }
  checks.push(
    ignored === true
      ? { id: "ignored", label: "Git ignores it", state: "pass", detail: "It stays private on this computer and can't be committed by accident." }
      : ignored === false
        ? {
            id: "ignored",
            label: "Git ignores it",
            state: "fail",
            detail: "Git isn't ignoring .env here, so private keys could be committed by accident. Update the base code, then refresh.",
          }
        : { id: "ignored", label: "Git ignores it", state: "warn", detail: "Couldn't check whether git ignores it." },
  );

  let hasTemplate = false;
  if (!existing) {
    const template = await lstat(path.join(dir, ENV_TEMPLATE)).catch(() => null);
    hasTemplate = !!template && template.isFile() && template.size <= MAX_ENV_BYTES;
    checks.push(
      hasTemplate
        ? { id: "template", label: "The .env.example template is there", state: "pass", detail: "It already has the port and the two CMS content IDs filled in." }
        : { id: "template", label: "The .env.example template is there", state: "fail", detail: "The template wasn't found in the base code folder. Update the base code, then refresh." },
    );
  }

  const ok = !!existing && missing.length === 0 && checks.every((c) => c.state !== "fail");
  return {
    ok,
    path: envPath,
    canCreate: !existing && hasTemplate && ignored === true,
    canFill: !!existing && missing.length > 0 && ignored === true,
    editable: !!existing && ignored === true,
    missing,
    headline: ok
      ? "Your settings file (.env) is in place"
      : !existing
        ? "Your settings file (.env) doesn't exist yet"
        : missing.length > 0
          ? `Your settings file is missing ${missing.length === 1 ? "a value" : `${missing.length} values`}`
          : "The settings file needs attention",
    checks,
  };
}

/**
 * Puts each value on its own `KEY=` line. Works line by line with plain string operations (no patterns
 * built from the values), so a value can never change how the rest of the file is read.
 */
export function applyEnvValues(template: string, values: Partial<EnvValues>): string {
  const eol = template.includes("\r\n") ? "\r\n" : "\n";
  const lines = template.split(/\r?\n/);
  for (const [key, value] of Object.entries(values)) {
    const hits = lines.flatMap((line, i) => (line.startsWith(`${key}=`) ? [i] : []));
    if (hits.length > 1) throw new Error("the same setting appears more than once");
    if (hits.length === 1) lines[hits[0]] = `${key}=${value}`;
    else {
      // Not in the file: add it at the bottom, before the final line break.
      if (lines[lines.length - 1] === "") lines.pop();
      lines.push(`${key}=${value}`, "");
    }
  }
  return lines.join(eol);
}

/** Writes a private temporary file next to .env, then swaps it in, so .env is never half written. */
export async function replaceEnvFile(dir: string, content: string): Promise<void> {
  const envPath = path.join(dir, ENV_FILE);
  const temp = path.join(dir, `.env.tmp-${randomBytes(6).toString("hex")}`);
  try {
    await writeFile(temp, content, { flag: "wx", mode: 0o600 });
    if (!(await lstat(envPath)).isFile()) throw new Error("not a regular file");
    await rename(temp, envPath);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

/** The two values that are safe to show in the form so they can be edited. The secrets are never read out. */
export async function readEnvPublicValues(dir: string = baseCodePath()): Promise<Partial<Record<EnvFieldKey, string>>> {
  const out: Partial<Record<EnvFieldKey, string>> = {};
  try {
    const lines = (await readFile(path.join(dir, ENV_FILE), "utf8")).split(/\r?\n/);
    for (const { key, secret } of ENV_FIELDS) {
      if (secret) continue;
      const hit = lines.find((line) => line.startsWith(`${key}=`));
      if (hit && isFilledEnvValue(key, hit.slice(key.length + 1))) out[key] = cleanPasted(hit.slice(key.length + 1));
    }
  } catch {
    // unreadable: show empty boxes
  }
  return out;
}

let savingEnv: Promise<EnvFormResult> | null = null;

/**
 * Saves the pasted values into .env: creates it from the template when it's missing, otherwise fills in
 * only the values that are still empty. Never replaces a value that's already set.
 * `raw` is untrusted form input: it's validated here, whatever the browser already checked.
 * `dir` exists for tests only.
 */
export function saveEnvValues(raw: Record<string, unknown>, options: { dir?: string } = {}): Promise<EnvFormResult> {
  savingEnv ??= doSaveEnv(raw, options.dir ?? baseCodePath()).finally(() => {
    savingEnv = null;
  });
  return savingEnv;
}

async function doSaveEnv(raw: Record<string, unknown>, dir: string): Promise<EnvFormResult> {
  // Only ever write into the real base code, never into a folder that merely has the right name.
  if (!(await getBaseRepoStatus(dir)).ok) {
    return { ok: false, message: "The base code isn't ready yet, so nothing was saved. Fix the base code check first." };
  }
  const status = await getEnvStatus(dir);
  if (status.ok) return { ok: true, message: "The .env file already has all four values. It wasn't changed." };
  if (!status.canCreate && !status.canFill) return { ok: false, message: "The .env file can't be saved yet. Fix the items marked above first." };

  // The server decides which values are needed; the form can't ask for more or less.
  const checked = validateEnvValues(raw, status.missing);
  if ("errors" in checked) return { ok: false, message: "Some values need fixing. See the notes under each box.", errors: checked.errors };

  const envPath = path.join(dir, ENV_FILE);
  try {
    if (status.canCreate) {
      const template = (await readFile(path.join(dir, ENV_TEMPLATE))).toString("utf8");
      // "wx" fails if anything (even a dangling symlink) is already called .env. 0600: only you can read it.
      await writeFile(envPath, applyEnvValues(template, checked.values), { flag: "wx", mode: 0o600 });
      return { ok: true, message: "Created .env with your values." };
    }

    // Fill in: change only the empty values.
    await replaceEnvFile(dir, applyEnvValues(await readFile(envPath, "utf8"), checked.values));
    return { ok: true, message: "Saved your values into .env." };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST" && status.canCreate) {
      return { ok: true, message: "The .env file already exists. It wasn't changed." };
    }
    // Deliberately generic: the error text could quote parts of the file.
    return { ok: false, message: "The .env file couldn't be saved. Check that you have permission to write in the base code folder." };
  }
}

/**
 * Changes values that are already in .env. Only the boxes that were filled in are written; a blank box
 * means "keep what's there", so secrets never have to be shown to be left alone. Every other line is untouched.
 * `dir` exists for tests only.
 */
export function updateEnvValues(raw: Record<string, unknown>, options: { dir?: string } = {}): Promise<EnvFormResult> {
  savingEnv ??= doUpdateEnv(raw, options.dir ?? baseCodePath()).finally(() => {
    savingEnv = null;
  });
  return savingEnv;
}

async function doUpdateEnv(raw: Record<string, unknown>, dir: string): Promise<EnvFormResult> {
  if (!(await getBaseRepoStatus(dir)).ok) {
    return { ok: false, message: "The base code isn't ready yet, so nothing was saved. Fix the base code check first." };
  }
  const status = await getEnvStatus(dir);
  if (!status.editable) return { ok: false, message: "The .env file can't be changed right now. Fix the items marked above first." };

  // Blank means keep. Only the four known settings can ever be written.
  const keys = ENV_FIELDS.map((f) => f.key).filter((key) => typeof raw[key] === "string" && cleanPasted(raw[key] as string) !== "");
  if (keys.length === 0) return { ok: true, message: "Nothing to change. Fill in a box to replace its value." };

  const checked = validateEnvValues(raw, keys);
  if ("errors" in checked) return { ok: false, message: "Some values need fixing. See the notes under each box.", errors: checked.errors };

  try {
    const current = await readFile(path.join(dir, ENV_FILE), "utf8");
    await replaceEnvFile(dir, applyEnvValues(current, checked.values));
    return { ok: true, message: `Saved. ${keys.length === 1 ? "1 value was" : `${keys.length} values were`} updated in .env.` };
  } catch {
    return { ok: false, message: "The .env file couldn't be saved. Check that you have permission to write in the base code folder." };
  }
}

// ───────────────────────── Helpers for running the base code ─────────────────────────

/** True once the project's packages are installed (Step 8: `yarn install`). */
export async function getInstallStatus(dir: string = baseCodePath()): Promise<{ installed: boolean }> {
  const next = await lstat(path.join(dir, "node_modules", "next", "package.json")).catch(() => null);
  return { installed: !!next && next.isFile() };
}

/** The port the base code's website uses, from its .env (the template has 3034). */
export async function readEnvPort(dir: string = baseCodePath()): Promise<number> {
  try {
    const line = (await readFile(path.join(dir, ENV_FILE), "utf8")).split(/\r?\n/).find((l) => l.startsWith("PORT="));
    const port = Number(cleanPasted(line?.slice(5) ?? ""));
    if (Number.isInteger(port) && port >= 1024 && port <= 65535) return port;
  } catch {
    // fall through to the default
  }
  return 3034;
}

/** The private values in .env, so command output can be scrubbed of them before it reaches the page. */
export async function readEnvSecrets(dir: string = baseCodePath(), extraKeys: string[] = []): Promise<string[]> {
  try {
    const lines = (await readFile(path.join(dir, ENV_FILE), "utf8")).split(/\r?\n/);
    const keys: string[] = ["OPTIMIZELY_GRAPH_SINGLE_KEY", "OPTIMIZELY_CMS_CLIENT_ID", "OPTIMIZELY_CMS_CLIENT_SECRET", ...extraKeys];
    return keys.flatMap((key) => {
      const hit = lines.find((l) => l.startsWith(`${key}=`));
      const value = hit ? cleanPasted(hit.slice(key.length + 1)) : "";
      return value.length >= 8 ? [value] : [];
    });
  } catch {
    return [];
  }
}
