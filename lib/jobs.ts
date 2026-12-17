/**
 * Runs the few commands the setup steps need (yarn install, the CMS checks, the dev website) and keeps
 * their output so the page can show it live.
 *
 * What makes this safe to expose to the page:
 *  - A fixed list of five commands. Nothing the page sends ever becomes part of a command line.
 *  - Always run inside the verified base code folder, and only once the base code and .env check out.
 *  - No shell. A cleaned environment: only what yarn and node need, none of this app's own variables.
 *  - Output has the .env secrets scrubbed and terminal colour codes removed before it leaves the server.
 *  - Writing to the CMS (`push`) is refused unless a clean preview (`push-dry`) just ran. The server
 *    enforces this, so it doesn't depend on the button being disabled.
 */
import { spawn, type ChildProcess } from "node:child_process";
import net from "node:net";
import {
  baseCodePath,
  getBaseRepoStatus,
  getEnvStatus,
  getInstallStatus,
  readEnvPort,
  readEnvSecrets,
} from "./base-repo";

export type JobKind = "install" | "align" | "push-dry" | "push" | "site";
type Def = { label: string; args: string[]; timeoutMs: number | null; needsPackages: boolean };

export const JOB_DEFS: Record<JobKind, Def> = {
  install: { label: "Install packages", args: ["install"], timeoutMs: 15 * 60_000, needsPackages: false },
  align: { label: "Check the CMS connection", args: ["cms:align"], timeoutMs: 3 * 60_000, needsPackages: true },
  "push-dry": { label: "Preview the content types", args: ["cms:push", "--dry"], timeoutMs: 3 * 60_000, needsPackages: true },
  // --allow-main unlocks the project's safety lock that stops it changing a CMS from the main folder.
  // Needed only once, to set up a new CMS, and only reachable after a clean preview.
  push: { label: "Add the content types to the CMS", args: ["cms:push", "--allow-main"], timeoutMs: 5 * 60_000, needsPackages: true },
  site: { label: "Start the website", args: ["dev"], timeoutMs: null, needsPackages: true },
};

export const isJobKind = (v: unknown): v is JobKind => typeof v === "string" && Object.hasOwn(JOB_DEFS, v);

export type JobState = "running" | "passed" | "failed" | "stopped" | "timeout";
export type SummaryKind = "passed" | "expected-missing" | "auth" | "other" | "preview-ok" | "preview-unexpected" | "nothing-to-push";
export type JobSnapshot = {
  kind: JobKind;
  state: JobState;
  startedAt: number;
  endedAt?: number;
  exitCode?: number | null;
  output: string;
  summary?: SummaryKind;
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

function clean(raw: string, secrets: string[]): string {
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
  return undefined;
}

// ── process handling ──────────────────────────────────────────────────────────

function cleanEnv(): NodeJS.ProcessEnv {
  const keep = new Set([
    "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LANGUAGE", "TERM", "TMPDIR", "TMP", "TEMP",
    "VOLTA_HOME", "NVM_DIR", "NVM_BIN", "FNM_DIR", "FNM_MULTISHELL_PATH", "COREPACK_HOME",
    "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME", "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS",
    "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy",
  ]);
  const env: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(process.env)) if (keep.has(key) || key.startsWith("LC_")) env[key] = value;
  // Drop the entries this app's own `yarn dev` added to PATH, so the command uses the base code's own tools.
  env.PATH = (process.env.PATH ?? "")
    .split(":")
    .filter((p) => p && !p.includes("node_modules/.bin") && !/\/xfs-[^/]+$/.test(p))
    .join(":");
  env.NO_COLOR = "1";
  env.FORCE_COLOR = "0";
  env.CI = "1";
  return env as NodeJS.ProcessEnv;
}

function killGroup(child: ChildProcess | undefined, signal: NodeJS.Signals) {
  if (!child?.pid) return;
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

export async function startJob(kind: JobKind): Promise<{ ok: boolean; message: string }> {
  const def = JOB_DEFS[kind];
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
  if (kind === "site") {
    const port = await readEnvPort(dir);
    if (await portInUse(port)) return { ok: false, message: `Something is already running on port ${port}. Open http://localhost:${port}, or stop it first.` };
  }

  const job: Job = { kind, state: "running", startedAt: Date.now(), rawOutput: "", secrets: await readEnvSecrets(dir) };
  jobs.set(kind, job);

  // No shell, fixed arguments. detached puts it in its own process group so Stop can end all of it.
  const child = spawn("yarn", def.args, { cwd: dir, env: cleanEnv(), detached: true, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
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
    if (job.state === "passed" || job.state === "failed") job.summary = parse(kind, clean(job.rawOutput, job.secrets), code);
  });

  console.info(`[jobs] started ${kind}`);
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
