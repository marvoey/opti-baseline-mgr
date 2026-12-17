/**
 * The demos: every git worktree of the base code except the base code itself. Git is the source of
 * truth, so a demo shows up here however it was made.
 *
 * Each demo's own .env is read only for a few harmless display values (name, prefix, port). Nothing
 * else in it is read out, and nothing here is ever written.
 */
import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { baseCodePath, cleanPasted, git } from "./base-repo";
import { portInUse } from "./jobs";

export type Demo = {
  branch: string;
  name: string;
  prefix: string | null;
  path: string;
  port: number | null;
  running: boolean;
  /** Git says the folder is gone (or can't be used). */
  broken: boolean;
};

const MAX_ENV_BYTES = 64 * 1024;

async function readDemoEnv(dir: string): Promise<Record<"SITE_NAME" | "SITE_PREFIX" | "PORT", string>> {
  const out = { SITE_NAME: "", SITE_PREFIX: "", PORT: "" };
  try {
    const file = path.join(dir, ".env");
    const info = await lstat(file);
    if (!info.isFile() || info.size > MAX_ENV_BYTES) return out;
    for (const line of (await readFile(file, "utf8")).split(/\r?\n/)) {
      for (const key of Object.keys(out) as (keyof typeof out)[]) {
        if (line.startsWith(`${key}=`)) out[key] = cleanPasted(line.slice(key.length + 1)).slice(0, 80);
      }
    }
  } catch {
    // no readable .env: the card just shows less
  }
  return out;
}

export async function listDemos(baseDir: string = baseCodePath()): Promise<Demo[]> {
  let porcelain = "";
  try {
    porcelain = await git(["worktree", "list", "--porcelain"], baseDir);
  } catch {
    return [];
  }

  const blocks = porcelain.split(/\n\n+/).map((b) => b.split("\n"));
  const demos = await Promise.all(
    blocks.slice(1).map(async (lines): Promise<Demo | null> => {
      const dir = lines.find((l) => l.startsWith("worktree "))?.slice(9);
      if (!dir || !path.isAbsolute(dir)) return null;
      const ref = lines.find((l) => l.startsWith("branch "))?.slice(7) ?? "";
      const branch = ref.startsWith("refs/heads/") ? ref.slice(11) : "(no branch)";
      const broken = lines.some((l) => l.startsWith("prunable"));
      const env = broken ? { SITE_NAME: "", SITE_PREFIX: "", PORT: "" } : await readDemoEnv(dir);
      const portNumber = Number(env.PORT);
      const port = Number.isInteger(portNumber) && portNumber >= 1024 && portNumber <= 65535 ? portNumber : null;
      return {
        branch,
        name: env.SITE_NAME || branch,
        prefix: env.SITE_PREFIX || null,
        path: dir,
        port,
        running: port !== null && !broken && (await portInUse(port)),
        broken,
      };
    }),
  );
  return demos.filter((d): d is Demo => d !== null).sort((a, b) => a.name.localeCompare(b.name));
}
