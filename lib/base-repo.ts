/**
 * The base code check.
 *
 * The manager needs one clean clone of the opti-baseline repo, kept in a folder named
 * `000-base-code` next to this app. Every demo is a git worktree of that clone.
 *
 * Server-only (it runs git and reads the disk). Nothing here takes input from a request:
 * the repo address, the folder and the branch are fixed constants, git runs without a
 * shell, and the clone never writes into a folder that already has files in it.
 */
import { execFile } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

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
  /** The folder that the app expects the base code to be in. */
  path: string;
  /** True when the folder is missing or empty, so cloning into it is safe. */
  canClone: boolean;
  headline: string;
  checks: Check[];
};
export type CloneResult = { ok: boolean; message: string };

/** The expected folder: `000-base-code` next to the folder this app runs from. */
export function baseCodePath(): string {
  return path.resolve(process.cwd(), "..", BASE_REPO.folder);
}

// Never prompt for credentials (the repo is public), never wait on a lock, and don't let a
// repository's own config start helper programs (fsmonitor) while we only want to read it.
const GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" };

async function git(args: string[], cwd: string, timeout = 15_000): Promise<string> {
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
        label: `Folder ${BASE_REPO.folder} exists`,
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
        label: `Folder ${BASE_REPO.folder} exists`,
        state: "fail",
        detail: "The folder couldn't be read. Check that you have permission to open it, then refresh.",
      });
      return summarize(checks, false, dir);
    }
  }

  if (entries === null || entries.length === 0) {
    checks.push({
      id: "folder",
      label: `Folder ${BASE_REPO.folder} exists`,
      state: "fail",
      detail: entries === null ? "No folder with this name was found next to the manager." : "The folder exists but it's empty.",
    });
    return summarize(checks, true, dir);
  }
  checks.push({ id: "folder", label: `Folder ${BASE_REPO.folder} exists`, state: "pass", detail: "Found next to the manager, where it belongs." });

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
