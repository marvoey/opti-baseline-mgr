/**
 * The demos: every git worktree of the base code except the base code itself. Git is the source of
 * truth, so a demo shows up here however it was made.
 *
 * Each demo's own .env is read for a few harmless display values (name, prefix, port, deployed
 * address) and, on the detail page, shown as text with every secret value hidden (see
 * `readDemoEnvForDisplay`). Nothing here is ever written.
 */
import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { baseCodePath, cleanPasted, git } from "./base-repo";
import { safeWebUrl } from "./demo-env-fields";
import { ENV_FIELDS } from "./env-fields";
import { portInUse } from "./jobs";

export type Demo = {
  branch: string;
  name: string;
  prefix: string | null;
  path: string;
  port: number | null;
  /** Where the demo is deployed, from DEPLOYED_URL in its .env. Only ever a plain http(s) address, otherwise null. */
  deployedUrl: string | null;
  running: boolean;
  /** Git says the folder is gone (or can't be used). */
  broken: boolean;
};

const MAX_ENV_BYTES = 64 * 1024;

async function readDemoEnv(dir: string): Promise<Record<"SITE_NAME" | "SITE_PREFIX" | "PORT" | "DEPLOYED_URL", string>> {
  const out = { SITE_NAME: "", SITE_PREFIX: "", PORT: "", DEPLOYED_URL: "" };
  try {
    const file = path.join(dir, ".env");
    const info = await lstat(file);
    if (!info.isFile() || info.size > MAX_ENV_BYTES) return out;
    for (const line of (await readFile(file, "utf8")).split(/\r?\n/)) {
      for (const key of Object.keys(out) as (keyof typeof out)[]) {
        if (line.startsWith(`${key}=`)) out[key] = cleanPasted(line.slice(key.length + 1)).slice(0, key === "DEPLOYED_URL" ? 301 : 80);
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
      const env = broken ? { SITE_NAME: "", SITE_PREFIX: "", PORT: "", DEPLOYED_URL: "" } : await readDemoEnv(dir);
      const portNumber = Number(env.PORT);
      const port = Number.isInteger(portNumber) && portNumber >= 1024 && portNumber <= 65535 ? portNumber : null;
      return {
        branch,
        name: env.SITE_NAME || branch,
        prefix: env.SITE_PREFIX || null,
        path: dir,
        port,
        deployedUrl: safeWebUrl(env.DEPLOYED_URL),
        running: port !== null && !broken && (await portInUse(port)),
        broken,
      };
    }),
  );
  return demos.filter((d): d is Demo => d !== null).sort((a, b) => a.name.localeCompare(b.name));
}

/** One demo by its branch name, or null. The branch only ever picks from git's own list; it is never used as a path. */
export async function getDemo(branch: string, baseDir: string = baseCodePath()): Promise<Demo | null> {
  if (!branch || branch === "(no branch)") return null;
  return (await listDemos(baseDir)).find((d) => d.branch === branch) ?? null;
}

// ───────────────────────── Showing a demo's .env ─────────────────────────

const HIDDEN = "••••••••";
// Names that mean "this is a secret". Matched on the setting's name, so a setting nobody has heard of is still covered.
const SECRET_NAME = /SECRET|TOKEN|PASS|KEY|PRIVATE|CREDENTIAL|AUTH|SIGNING|SALT|DSN|COOKIE|CONNECTION/i;
const KNOWN_SECRETS = new Set<string>(ENV_FIELDS.filter((f) => f.secret).map((f) => f.key));
// An address with a username and password in it: https://user:pass@host
const URL_WITH_LOGIN = /:\/\/[^/\s:@]+:[^/\s@]+@/;
/** True when the value of this setting should never be shown: by its name, or because the address in it has a login. */
export function isSecretSetting(key: string, value: string): boolean {
  return KNOWN_SECRETS.has(key) || SECRET_NAME.test(key) || URL_WITH_LOGIN.test(value);
}
const ASSIGNMENT = /^(\s*(?:#\s*)?(?:export\s+)?)([A-Za-z_][A-Za-z0-9_.-]*)(\s*=)(.*)$/;

export type EnvDisplay =
  | { state: "ok"; text: string; hidden: number; settings: number }
  | { state: "missing" }
  | { state: "unreadable" };

/** One line of a .env file, with the value swapped for dots if it could be a secret. Returns the line and whether it was hidden. */
export function maskEnvLine(line: string): { text: string; hidden: boolean } {
  if (line.trim() === "") return { text: line, hidden: false };
  const match = ASSIGNMENT.exec(line);
  if (match) {
    const [, before, key, equals, value] = match;
    // Empty means "not filled in yet", which is worth seeing as it is.
    if (value.trim() === "") return { text: line, hidden: false };
    if (isSecretSetting(key, value)) return { text: `${before}${key}${equals}${HIDDEN}`, hidden: true };
    return { text: line, hidden: false };
  }
  // A plain comment is shown. Anything else isn't a line we understand, so it isn't shown.
  if (line.trimStart().startsWith("#")) return { text: line, hidden: false };
  return { text: HIDDEN, hidden: true };
}

/**
 * The text of a demo's .env for the detail page. The hiding happens here on the server, so a secret
 * value never leaves it. Reads only a normal file of sensible size (never through a symlink).
 */
export async function readDemoEnvForDisplay(dir: string): Promise<EnvDisplay> {
  const file = path.join(dir, ".env");
  let info;
  try {
    info = await lstat(file);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? { state: "missing" } : { state: "unreadable" };
  }
  if (!info.isFile() || info.size > MAX_ENV_BYTES) return { state: "unreadable" };
  try {
    let hidden = 0;
    let settings = 0;
    const lines = (await readFile(file, "utf8")).split(/\r?\n/).map((line) => {
      const masked = maskEnvLine(line);
      if (masked.hidden) hidden++;
      if (/^\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_.-]*\s*=/.test(line)) settings++; // a real setting, not a comment
      return masked.text;
    });
    return { state: "ok", text: lines.join("\n").trimEnd(), hidden, settings };
  } catch {
    return { state: "unreadable" };
  }
}
