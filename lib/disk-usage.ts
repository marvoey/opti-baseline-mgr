/**
 * How much disk space each demo, the base code and this manager take. Read-only: it only lists folders
 * and reads file sizes. It never follows a symlink or junction (so it can't count something twice or
 * wander outside the folder).
 *
 * Counting a folder with `node_modules` takes seconds, so every size is kept in a file (see disk-cache.ts) and
 * measured again only when: Refresh is pressed, space was freed, packages were installed (the install code resets
 * the entry), or a folder has no kept size yet. A folder whose packages appeared or vanished since the last count
 * (installed by hand in a terminal, say) is also measured again.
 */
import { lstat, readdir } from "node:fs/promises";
import path from "node:path";
import { baseCodePath } from "./base-repo";
import { loadDiskEntries, saveDiskEntries } from "./disk-cache";
import { listDemos } from "./demos";

export type DiskUsage = {
  /** Bytes by demo folder path. A demo whose folder can't be read is missing. */
  demos: Record<string, number>;
  /** Whether each demo has its packages installed (a `node_modules` folder), by folder path. */
  packages: Record<string, boolean>;
  base: number | null;
  manager: number | null;
  /** Base code + manager + every demo. */
  total: number;
};

const MAX_ENTRIES = 2_000_000; // a safety stop, far above any real project
let inflight: Promise<DiskUsage> | null = null;

/** Total size in bytes of the files under `root`, not following links. Folders that can't be read count as zero. */
export async function folderSize(root: string): Promise<number> {
  return (await folderStats(root)).bytes;
}

/** Size in bytes and number of files under `root`, not following links. */
export async function folderStats(root: string): Promise<{ bytes: number; files: number }> {
  let total = 0;
  let files = 0;
  let seen = 0;
  let level = [root];
  while (level.length > 0 && seen <= MAX_ENTRIES) {
    const next: string[] = [];
    // A slice of folders at a time, so the number of open reads stays bounded.
    for (let i = 0; i < level.length; i += 32) {
      await Promise.all(
        level.slice(i, i + 32).map(async (dir) => {
          let entries;
          try {
            entries = await readdir(dir, { withFileTypes: true });
          } catch {
            return;
          }
          await Promise.all(
            entries.map(async (entry) => {
              seen++;
              if (entry.isSymbolicLink()) return;
              const full = path.join(dir, entry.name);
              if (entry.isDirectory()) next.push(full);
              else if (entry.isFile()) {
                try {
                  // Read the size first: `total += await ...` would use a stale total when walks overlap.
                  const { size } = await lstat(full);
                  total += size;
                  files++;
                } catch {
                  // vanished while counting
                }
              }
            }),
          );
        }),
      );
    }
    level = next;
  }
  return { bytes: total, files };
}

async function hasPackages(dir: string): Promise<boolean> {
  try {
    return (await lstat(path.join(dir, "node_modules"))).isDirectory();
  } catch {
    return false;
  }
}

/** The size of one folder: the kept answer, unless there is none, Refresh was pressed, or its packages appeared or vanished. */
async function sizeOf(dir: string, refresh: boolean): Promise<{ bytes: number; installed: boolean }> {
  const known = await loadDiskEntries();
  const key = path.resolve(dir);
  const installed = await hasPackages(key);
  const hit = known[key];
  if (!refresh && hit && hit.installed === installed) return { bytes: hit.bytes, installed };
  const bytes = await folderSize(key);
  known[key] = { bytes, at: Date.now(), installed };
  return { bytes, installed };
}

async function compute(refresh: boolean): Promise<DiskUsage> {
  const baseDir = path.resolve(baseCodePath());
  const managerDir = path.resolve(process.cwd());
  const demos = (await listDemos(baseDir)).filter((d) => !d.broken);
  const [baseSize, managerSize, ...results] = await Promise.all([sizeOf(baseDir, refresh), sizeOf(managerDir, refresh), ...demos.map((d) => sizeOf(d.path, refresh))]);
  const sizes = results.map((r) => r.bytes);
  const byDemo: Record<string, number> = {};
  const packages: Record<string, boolean> = {};
  demos.forEach((d, i) => {
    byDemo[d.path] = sizes[i];
    packages[d.path] = results[i].installed;
  });
  // Forget folders that are no longer demos, then keep the answers for the next start.
  const live = new Set([baseDir, managerDir, ...demos.map((d) => path.resolve(d.path))]);
  const known = await loadDiskEntries();
  for (const key of Object.keys(known)) if (!live.has(key)) delete known[key];
  await saveDiskEntries();
  return { demos: byDemo, packages, base: baseSize.bytes, manager: managerSize.bytes, total: baseSize.bytes + managerSize.bytes + sizes.reduce((a, b) => a + b, 0) };
}

export async function getDiskUsage(refresh = false): Promise<DiskUsage> {
  inflight ??= compute(refresh).finally(() => {
    inflight = null;
  });
  return inflight;
}
