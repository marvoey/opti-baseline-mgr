/**
 * The kept folder sizes (a small file in the manager's folder, so a restart keeps them). A size is only ever
 * measured again when the person presses Refresh, when space was freed, or when packages were installed.
 * Kept separate from the counting so the install code can reset an entry without importing the whole disk-usage module.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export type DiskEntry = { bytes: number; at: number; installed: boolean };

const CACHE_FILE = path.join(process.cwd(), ".disk-usage-cache.json");
let entries: Record<string, DiskEntry> | null = null;

export async function loadDiskEntries(): Promise<Record<string, DiskEntry>> {
  if (entries) return entries;
  try {
    const parsed: unknown = JSON.parse(await readFile(CACHE_FILE, "utf8"));
    entries = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, DiskEntry>) : {};
  } catch {
    entries = {};
  }
  return entries;
}

export async function saveDiskEntries(): Promise<void> {
  try {
    await writeFile(CACHE_FILE, JSON.stringify(await loadDiskEntries()));
  } catch {
    // read-only folder: the sizes are just not kept between starts
  }
}

/** Forget one folder's size (its files just changed), so the next count measures it again. */
export async function invalidateDiskUsage(dir: string): Promise<void> {
  delete (await loadDiskEntries())[path.resolve(dir)];
  await saveDiskEntries();
}

/** Forget every size, for a change that may have touched any folder (a new demo was created). */
export async function invalidateAllDiskUsage(): Promise<void> {
  entries = {};
  await saveDiskEntries();
}
