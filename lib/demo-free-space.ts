/**
 * "Free disk space" for one demo: deletes what `yarn install` put in the demo's folder, and nothing else.
 *
 * Rules, all enforced here whatever the page sent:
 *  - The demo is picked by its branch from git's own list; its folder comes from git, never from the request.
 *  - Only a fixed list of install leftovers is removed (see TARGETS). Each one is resolved inside the demo's
 *    folder, skipped if git tracks anything in it, and a link is removed as a link, never followed.
 *  - Not while the demo's website is running or installing (the files are in use), not twice at once, and never the base code or the manager.
 *  - Nothing is logged with names, and errors from the file system are never passed on.
 *
 * Deleting 30,000 files takes a while, so it runs in the background: the folders are counted first, then deleted piece by piece
 * (each package folder separately) while `freeSpaceProgress` reports how far it got. Start installs the packages again by itself.
 */
import { lstat, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { baseCodePath, git } from "./base-repo";
import { invalidateDiskUsage } from "./disk-cache";
import { folderStats } from "./disk-usage";
import { isManagedSiteRunning } from "./demo-sites";
import { getDemo } from "./demos";
import { freeSpaceTasks, type FreeSpaceProgress } from "./free-space-state";

// What yarn install creates. `.yarn/releases`, `patches`, `plugins` and `versions` are part of the project, so they stay.
const TARGETS = ["node_modules", ".yarn/cache", ".yarn/unplugged", ".yarn/install-state.gz", ".yarn/build-state.yml", ".pnp.cjs", ".pnp.loader.mjs"];
const PARALLEL = 4;
const KEEP_FINISHED_MS = 5 * 60_000;

export type FreeSpaceStart = { ok: boolean; message: string };
type Item = { full: string; files: number; bytes: number };

const fail = (message: string): FreeSpaceStart => ({ ok: false, message });

/** Checks everything, then starts the deleting in the background and returns at once. */
export async function startFreeDemoSpace(branch: unknown): Promise<FreeSpaceStart> {
  const demo = typeof branch === "string" ? await getDemo(branch) : null;
  if (!demo || demo.broken) return fail("That demo wasn't found. Refresh the page.");

  const dir = path.resolve(demo.path);
  if ([path.resolve(baseCodePath()), path.resolve(process.cwd())].includes(dir)) return fail("This folder can't be cleaned from here.");
  if (freeSpaceTasks.get(demo.path)?.state === "running") return fail("This is already being cleaned.");
  if (demo.running || isManagedSiteRunning(demo.branch)) return fail("Stop the website first. Its files are in use while it runs or installs.");

  // A target that git tracks is part of the project, so it is left alone.
  let tracked = "";
  try {
    tracked = await git(["ls-files", "--", ...TARGETS], dir);
  } catch {
    return fail("Couldn't check the folder with git, so nothing was deleted.");
  }
  const trackedLines = tracked.split("\n");
  const targets = TARGETS.filter((t) => !trackedLines.some((line) => line === t || line.startsWith(`${t}/`)));

  const progress: FreeSpaceProgress = { state: "running", phase: "counting", filesTotal: 0, filesDone: 0, bytesFreed: 0, message: "Counting the files…", updatedAt: Date.now() };
  freeSpaceTasks.set(demo.path, progress);
  void run(dir, demo.path, targets, progress);
  return { ok: true, message: "Started." };
}

export function freeSpaceProgress(branchPath: string): FreeSpaceProgress | null {
  return freeSpaceTasks.get(branchPath) ?? null;
}

async function run(dir: string, key: string, targets: string[], progress: FreeSpaceProgress) {
  const finish = (state: "done" | "failed", message: string) => {
    progress.state = state;
    progress.message = message;
    progress.updatedAt = Date.now();
    setTimeout(() => {
      if (freeSpaceTasks.get(key) === progress) freeSpaceTasks.delete(key);
    }, KEEP_FINISHED_MS).unref();
  };

  try {
    // 1. Work out the pieces and how many files each has. A big folder is split into its children, so progress moves.
    const pieces: Item[] = [];
    const wholes: string[] = []; // the folders to remove once their children are gone
    for (const target of targets) {
      const full = path.resolve(dir, target);
      if (!full.startsWith(dir + path.sep)) continue; // never outside the demo's folder
      let info;
      try {
        info = await lstat(full);
      } catch {
        continue; // not there
      }
      if (info.isDirectory()) {
        wholes.push(full);
        for (const child of await readdir(full, { withFileTypes: true })) {
          const childPath = path.join(full, child.name);
          if (child.isDirectory()) pieces.push({ full: childPath, ...(await folderStats(childPath)) });
          else pieces.push({ full: childPath, files: 1, bytes: child.isFile() ? (await lstat(childPath).catch(() => ({ size: 0 }))).size : 0 });
        }
      } else {
        pieces.push({ full, files: 1, bytes: info.isFile() ? info.size : 0 });
      }
    }
    progress.filesTotal = pieces.reduce((a, p) => a + p.files, 0);
    progress.phase = "deleting";
    progress.message = "Deleting…";

    // 2. Delete the pieces a few at a time.
    const queue = [...pieces];
    await Promise.all(
      Array.from({ length: PARALLEL }, async () => {
        for (let item = queue.pop(); item; item = queue.pop()) {
          // For a link, rm removes the link itself and leaves whatever it pointed at.
          await rm(item.full, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
          progress.filesDone += item.files;
          progress.bytesFreed += item.bytes;
          progress.updatedAt = Date.now();
        }
      }),
    );
    for (const whole of wholes) await rm(whole, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });

    await invalidateDiskUsage(dir);
    console.info("[demo-free-space] finished");
    finish("done", pieces.length === 0 ? "Nothing to free: the packages aren't installed." : "Done. Start installs the packages again when the demo is needed.");
  } catch {
    await invalidateDiskUsage(dir);
    console.info("[demo-free-space] stopped");
    finish("failed", "Some files couldn't be deleted. They may be in use by another program (an editor or a terminal in that folder). Close it and try again.");
  }
}
