/**
 * Runs the few commands the setup steps need (yarn install, the CMS checks, the dev website) and keeps
 * their output so the page can show it live.
 *
 * What makes this safe to expose to the page:
 *  - A fixed list of commands. The only things the page sends that reach a command line are the four
 *    demo values, and those are re-checked on the server with strict rules (see demo-fields.ts).
 *  - Always run inside the verified base code folder, and only once the base code and .env check out.
 *  - No shell. A cleaned environment: only what yarn and node need, none of this app's own variables.
 *  - Output has the .env secrets scrubbed and terminal colour codes removed before it leaves the server.
 *  - Writing to the CMS (`push`, `demo-create`) is refused unless a clean preview (`push-dry`,
 *    `demo-dry`) just ran, for exactly the same values. The server enforces this, so it doesn't depend
 *    on the button being disabled.
 */
import { IS_NATIVE_WINDOWS } from "./platform";
import { invalidateAllDiskUsage, invalidateDiskUsage } from "./disk-cache";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { sameDemo, validateDemo, type DemoInput } from "./demo-fields";
import {
  baseCodePath,
  getBaseRepoStatus,
  getEnvStatus,
  getInstallStatus,
  readEnvPort,
  readEnvSecrets,
} from "./base-repo";

export type JobKind = "install" | "align" | "push-dry" | "push" | "site" | "demo-dry" | "demo-create" | "recreate-install";
type Def = { label: string; args: string[]; timeoutMs: number | null; needsPackages: boolean };

export const JOB_DEFS: Record<JobKind, Def> = {
  install: { label: "Install packages", args: ["install"], timeoutMs: 15 * 60_000, needsPackages: false },
  align: { label: "Check the CMS connection", args: ["cms:align"], timeoutMs: 3 * 60_000, needsPackages: true },
  "push-dry": { label: "Preview the content types", args: ["cms:push", "--dry"], timeoutMs: 3 * 60_000, needsPackages: true },
  // --allow-main unlocks the project's safety lock that stops it changing a CMS from the main folder.
  // Needed only once, to set up a new CMS, and only reachable after a clean preview.
  push: { label: "Add the content types to the CMS", args: ["cms:push", "--allow-main"], timeoutMs: 5 * 60_000, needsPackages: true },
  site: { label: "Start the website", args: ["dev"], timeoutMs: null, needsPackages: true },
  // The demo commands add the four checked values (and --dry or --resume) in demoArgs().
  "demo-dry": { label: "Preview the demo", args: ["site:new:local"], timeoutMs: 3 * 60_000, needsPackages: true },
  // Creating the CMS pieces, the folder and the .env, then yarn install in the new folder.
  "demo-create": { label: "Create the demo", args: ["site:new:local"], timeoutMs: 25 * 60_000, needsPackages: true },
  // yarn install inside a demo folder that was just recreated from an existing branch. Its folder is given by
  // the server (from git's list of worktrees), never by the page: see the `cwd` option of startJob.
  "recreate-install": { label: "Install the demo's packages", args: ["install"], timeoutMs: 15 * 60_000, needsPackages: false },
};

const isDemoKind = (kind: JobKind) => kind === "demo-dry" || kind === "demo-create";

/** The full command line for a demo job. Every value was checked by validateDemo, and none can start with "-". */
function demoArgs(kind: "demo-dry" | "demo-create", demo: DemoInput, resume: boolean): string[] {
  const args = [...JOB_DEFS[kind].args, demo.branch, "--prefix", demo.prefix, "--name", demo.name, "--opp", demo.opp];
  if (kind === "demo-dry") args.push("--dry");
  else if (resume) args.push("--resume");
  return args;
}

export const isJobKind = (v: unknown): v is JobKind => typeof v === "string" && Object.hasOwn(JOB_DEFS, v);

export type JobState = "running" | "passed" | "failed" | "stopped" | "timeout";
export type SummaryKind =
  | "passed"
  | "expected-missing"
  | "auth"
  | "other"
  | "preview-ok"
  | "preview-unexpected"
  | "nothing-to-push"
  | "demo-preview-ok"
  | "demo-created"
  | "demo-blocked";
export type JobSnapshot = {
  kind: JobKind;
  state: JobState;
  startedAt: number;
  endedAt?: number;
  exitCode?: number | null;
  output: string;
  summary?: SummaryKind;
  /** For the demo commands: what the command was run for, and, when the script refused, why. */
  demo?: DemoInput;
  resume?: boolean;
  problems?: string[];
};

const EXPECTED_TYPES = ["Page", "RichTextBlock"];
const MAX_OUTPUT = 200_000;
const VIEW_OUTPUT = 40_000;
const PREVIEW_VALID_MS = 15 * 60_000;

type Job = Omit<JobSnapshot, "output"> & { rawOutput: string; child?: ChildProcess; timer?: NodeJS.Timeout; stopRequested?: boolean; timedOut?: boolean; secrets: string[] };

// Kept on globalThis so a hot reload in development doesn't lose track of a running website.
const g = globalThis as unknown as { __demoMgrJobs?: Map<JobKind, Job>; __demoMgrJobsExit?: boolean };
const jobs = (g.__demoMgrJobs ??= new Map<JobKind, Job>());

if (!g.__demoMgrJobsExit) {
  g.__demoMgrJobsExit = true;
  process.on("exit", () => {
    for (const job of jobs.values()) if (job.state === "running") killGroup(job.child, "SIGKILL");
  });
}

// ── output ──────────────────────────────────────────────────────────────────────

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

export function clean(raw: string, secrets: string[]): string {
  let text = raw.replace(ANSI, "");
  for (const secret of secrets) text = text.split(secret).join("••••••");
  return text;
}

function parse(kind: JobKind, text: string, exitCode: number | null): SummaryKind | undefined {
  if (kind === "align") {
    if (/\b(401|403)\b|unauthori[sz]ed|Missing environment variable/i.test(text)) return "auth";
    if (/✗\s+\S+\s+DRIFT/.test(text) || /\b[1-9]\d* lint error/.test(text)) return "other";
    if (exitCode === 0) return "passed";
    const missing = [...text.matchAll(/✗\s+(\S+)\s+MISSING in CMS/g)].map((m) => m[1]).sort();
    return missing.length > 0 && missing.join() === [...EXPECTED_TYPES].sort().join() ? "expected-missing" : "other";
  }
  if (kind === "push-dry" && exitCode === 0) {
    if (/Nothing to push/i.test(text)) return "nothing-to-push";
    const listed = [...text.matchAll(/^\s*→\s+(\S+)\s*$/gm)].map((m) => m[1]).sort();
    return listed.join() === [...EXPECTED_TYPES].sort().join() ? "preview-ok" : "preview-unexpected";
  }
  if (kind === "demo-dry" || kind === "demo-create") {
    if (exitCode === 0) return kind === "demo-dry" ? "demo-preview-ok" : "demo-created";
    return /Cannot continue/.test(text) ? "demo-blocked" : "other";
  }
  return undefined;
}

/** The reasons the script gave when it refused to go ahead ("✗ branch "acme" already exists …"). */
function blockedReasons(text: string): string[] {
  const at = text.indexOf("Cannot continue");
  if (at < 0) return [];
  return [...text.slice(at).matchAll(/^\s*✗\s+(.+)$/gm)].map((m) => m[1].trim().slice(0, 400)).slice(0, 10);
}

// ── process handling ──────────────────────────────────────────────────────────

export function cleanEnv(): NodeJS.ProcessEnv {
  const keep = new Set([
    "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LANGUAGE", "TERM", "TMPDIR", "TMP", "TEMP",
    "VOLTA_HOME", "NVM_DIR", "NVM_BIN", "FNM_DIR", "FNM_MULTISHELL_PATH", "COREPACK_HOME",
    "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME", "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS",
    "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy",
  ]);
  // Native Windows: programs need these to start at all (yarn, git, node look in them). Names there are
  // case-insensitive ("Path", "SystemRoot"), so compare in upper case and keep the original spelling.
  const windowsKeep = new Set([
    "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "USERPROFILE", "USERNAME", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA",
    "PROGRAMDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMW6432", "ALLUSERSPROFILE", "COREPACK_HOME",
  ]);
  const env: Record<string, string | undefined> = {};
  let pathKey = "PATH";
  for (const [key, value] of Object.entries(process.env)) {
    if (IS_NATIVE_WINDOWS && key.toUpperCase() === "PATH") pathKey = key;
    if (keep.has(key) || key.startsWith("LC_") || (IS_NATIVE_WINDOWS && windowsKeep.has(key.toUpperCase()))) env[key] = value;
  }
  // Drop the entries this app's own `yarn dev` added to PATH, so the command uses the base code's own tools.
  // The separator is ";" on native Windows (paths contain ":" there) and ":" everywhere else, WSL included.
  const sep = IS_NATIVE_WINDOWS ? ";" : ":";
  env[pathKey] = (process.env[pathKey] ?? "")
    .split(sep)
    .filter((p) => p && !p.replaceAll("\\", "/").includes("node_modules/.bin") && !/\/xfs-[^/]+$/.test(p.replaceAll("\\", "/")))
    .join(sep);
  env.NO_COLOR = "1";
  env.FORCE_COLOR = "0";
  env.CI = "1";
  return env as NodeJS.ProcessEnv;
}

export function killGroup(child: ChildProcess | undefined, signal: NodeJS.Signals) {
  if (!child?.pid) return;
  if (IS_NATIVE_WINDOWS) {
    // Native Windows has no process groups to signal: ending the yarn process alone would leave the website it started
    // running. taskkill /T ends the whole tree. The pid is a number from spawn, and there is no shell.
    // spawnSync so it also works inside the "exit" handler, where nothing asynchronous would finish.
    const r = spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    if (!r.error) return; // it ran (a non-zero exit just means the process was already gone)
    try {
      child.kill(signal);
    } catch {
      // already gone
    }
    return;
  }
  try {
    process.kill(-child.pid, signal); // the whole group: yarn starts node, which starts more
  } catch {
    try {
      child.kill(signal);
    } catch {
      // already gone
    }
  }
}

export function portInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: "127.0.0.1" });
    socket.setTimeout(800);
    socket.once("connect", () => (socket.destroy(), resolve(true)));
    socket.once("timeout", () => (socket.destroy(), resolve(false)));
    socket.once("error", () => resolve(false));
  });
}

// ── public API ────────────────────────────────────────────────────────────────

export function snapshots(): Record<JobKind, JobSnapshot | null> {
  const out = {} as Record<JobKind, JobSnapshot | null>;
  for (const kind of Object.keys(JOB_DEFS) as JobKind[]) {
    const job = jobs.get(kind);
    if (!job) {
      out[kind] = null;
      continue;
    }
    const { rawOutput, child: _child, timer: _timer, stopRequested: _s, timedOut: _t, secrets, ...rest } = job;
    void [_child, _timer, _s, _t];
    out[kind] = { ...rest, output: clean(rawOutput, secrets).slice(-VIEW_OUTPUT) };
  }
  return out;
}

type StartOptions = { demo?: DemoInput; resume?: boolean; /** Only for "recreate-install": the demo folder to run in. Must come from git, never from a request. */ cwd?: string };

export async function startJob(kind: JobKind, options: StartOptions = {}): Promise<{ ok: boolean; message: string }> {
  const def = JOB_DEFS[kind];

  // A demo command is only ever started with four values that pass the server's own check.
  let demo: DemoInput | undefined;
  if (isDemoKind(kind)) {
    const checked = validateDemo({ ...options.demo });
    if (!checked.ok) return { ok: false, message: "Check the highlighted boxes." };
    demo = checked.value;
    // The opportunity folder must not be the folder that holds the base code itself.
    if (demo.opp === path.basename(path.dirname(baseCodePath()))) {
      return { ok: false, message: `"${demo.opp}" is the folder the base code lives in. Choose another opportunity folder.` };
    }
  } else if (options.demo) {
    return { ok: false, message: "Unknown step." };
  }

  // Only the recreate step runs somewhere other than the base code, and it must be told where.
  if ((kind === "recreate-install") !== (options.cwd !== undefined)) return { ok: false, message: "Unknown step." };

  if (jobs.get(kind)?.state === "running") return { ok: false, message: `"${def.label}" is already running.` };

  const busy = [...jobs.values()].find((j) => j.state === "running" && j.kind !== kind && (kind === "install" || j.kind === "install" || (kind !== "site" && j.kind !== "site")));
  if (busy) return { ok: false, message: `Wait for "${JOB_DEFS[busy.kind].label}" to finish first.` };

  const dir = baseCodePath();
  if (!(await getBaseRepoStatus(dir)).ok) return { ok: false, message: "The base code isn't ready. Fix the base code check first." };
  if (!(await getEnvStatus(dir)).ok) return { ok: false, message: "The settings file isn't complete. Fill in the four values first." };
  if (def.needsPackages && !(await getInstallStatus(dir)).installed) return { ok: false, message: "Install the packages first." };

  if (kind === "push") {
    const preview = jobs.get("push-dry");
    if (!preview || preview.state !== "passed" || preview.summary !== "preview-ok" || Date.now() - (preview.endedAt ?? 0) > PREVIEW_VALID_MS) {
      return { ok: false, message: "Run the preview first. It must list exactly Page and RichTextBlock." };
    }
  }
  if (kind === "demo-create") {
    if (!demo) return { ok: false, message: "Unknown step." };
    const last = jobs.get("demo-create");
    if (options.resume === true) {
      // Trying again where it stopped: only for an earlier run of this same demo that didn't finish. That run
      // already went through the preview check, and finishing it can take longer than the preview stays valid.
      if (!(last && last.state !== "running" && last.state !== "passed" && sameDemo(last.demo, demo))) {
        return { ok: false, message: "There's nothing to continue. Create the demo instead." };
      }
    } else {
      const preview = jobs.get("demo-dry");
      if (!preview || preview.state !== "passed" || preview.summary !== "demo-preview-ok" || Date.now() - (preview.endedAt ?? 0) > PREVIEW_VALID_MS || !sameDemo(preview.demo, demo)) {
        return { ok: false, message: "Preview this demo first. If you changed anything since the preview, preview again." };
      }
      if (last?.state === "passed" && sameDemo(last.demo, demo)) return { ok: false, message: "This demo was already created." };
    }
  }
  if (kind === "site") {
    const port = await readEnvPort(dir);
    if (await portInUse(port)) return { ok: false, message: `Something is already running on port ${port}. Open http://localhost:${port}, or stop it first.` };
  }

  const resume = kind === "demo-create" && options.resume === true;
  const job: Job = { kind, state: "running", startedAt: Date.now(), rawOutput: "", secrets: await readEnvSecrets(dir), demo, resume: resume || undefined };
  jobs.set(kind, job);
  const commandArgs = demo && (kind === "demo-dry" || kind === "demo-create") ? demoArgs(kind, demo, resume) : def.args;

  // No shell, fixed arguments. detached puts it in its own process group so Stop can end all of it.
  // The demo script puts new demo folders under OPPS_ROOT. Left alone it guesses two levels above the base code,
  // which is not the folder this app and the base code share. Point it at that folder (a fixed path, never user input).
  const env = isDemoKind(kind) ? { ...cleanEnv(), OPPS_ROOT: path.resolve(process.cwd(), "..") } : cleanEnv();
  const child = spawn("yarn", commandArgs, { cwd: options.cwd ?? dir, env, detached: true, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  job.child = child;
  const append = (chunk: Buffer) => {
    job.rawOutput = (job.rawOutput + chunk.toString("utf8")).slice(-MAX_OUTPUT);
  };
  child.stdout?.on("data", append);
  child.stderr?.on("data", append);
  if (def.timeoutMs) {
    job.timer = setTimeout(() => {
      job.timedOut = true;
      killGroup(child, "SIGTERM");
    }, def.timeoutMs);
  }

  child.once("error", (error) => {
    clearTimeout(job.timer);
    job.state = "failed";
    job.endedAt = Date.now();
    job.rawOutput += (error as NodeJS.ErrnoException).code === "ENOENT" ? "\nYarn wasn't found on this computer. Install it (Step 5 of the setup guide).\n" : "\nThe command couldn't be started.\n";
  });
  child.once("close", (code) => {
    clearTimeout(job.timer);
    if (job.state !== "running") return;
    job.exitCode = code;
    job.endedAt = Date.now();
    job.state = job.stopRequested ? "stopped" : job.timedOut ? "timeout" : code === 0 ? "passed" : "failed";
    // Packages or a demo folder just changed on disk, so the kept sizes for them are out of date.
    if (kind === "install") void invalidateDiskUsage(options.cwd ?? dir);
    else if (kind === "recreate-install" && options.cwd) void invalidateDiskUsage(options.cwd);
    else if (kind === "demo-create") void invalidateAllDiskUsage();
    if (job.state === "passed" || job.state === "failed") {
      const text = clean(job.rawOutput, job.secrets);
      job.summary = parse(kind, text, code);
      if (job.summary === "demo-blocked") job.problems = blockedReasons(text);
    }
  });

  console.info(`[jobs] started ${kind}`); // never the values: a demo name can identify a customer
  return { ok: true, message: `${def.label} started.` };
}

export function stopJob(kind: JobKind): { ok: boolean; message: string } {
  const job = jobs.get(kind);
  if (!job || job.state !== "running") return { ok: true, message: "It isn't running." };
  job.stopRequested = true;
  killGroup(job.child, "SIGTERM");
  setTimeout(() => job.state === "running" && killGroup(job.child, "SIGKILL"), 5_000).unref();
  console.info(`[jobs] stop requested for ${kind}`);
  return { ok: true, message: "Stopping…" };
}
