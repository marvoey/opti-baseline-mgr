/**
 * Starts and stops the demo websites (`yarn dev` inside a demo's own folder) and keeps their output.
 * If the demo's packages aren't installed yet, Start runs `yarn install` first, then `yarn dev`.
 *
 * Safety, in the same spirit as jobs.ts:
 *  - The page only ever names a demo by its branch. The folder comes from git's own list of worktrees,
 *    never from the request, so a request can't point the command at some other folder.
 *  - One fixed command, no shell, a cleaned environment, its own process group so Stop ends all of it.
 *  - Output is scrubbed of the secrets in that demo's .env before it leaves the server.
 *  - A limit on how many run at once, because each one is a full Next.js dev server.
 *  - Only a website started here can be stopped here. One started elsewhere is left alone.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { lstat, stat } from "node:fs/promises";
import path from "node:path";
import { readEnvSecrets } from "./base-repo";
import { invalidateDiskUsage } from "./disk-cache";
import { isFreeingSpace } from "./free-space-state";
import { listDemos, type Demo } from "./demos";
import { clean, cleanEnv, killGroup } from "./jobs";

const MAX_RUNNING = 4;
const MAX_OUTPUT = 100_000;
const VIEW_OUTPUT = 20_000;
const INSTALL_TIMEOUT_MS = 15 * 60_000; // same allowance as the base code's install step

type Site = {
  state: "running" | "failed" | "stopped";
  startedAt: number;
  endedAt?: number;
  rawOutput: string;
  child?: ChildProcess;
  /** Which command is going: the package install that comes first when needed, then the website. */
  phase: "installing" | "dev";
  stopRequested?: boolean;
  secrets: string[];
};

// On globalThis so a hot reload in development doesn't lose track of running websites.
const g = globalThis as unknown as { __demoMgrSites?: Map<string, Site>; __demoMgrSitesExit?: boolean };
const sites = (g.__demoMgrSites ??= new Map<string, Site>());

if (!g.__demoMgrSitesExit) {
  g.__demoMgrSitesExit = true;
  process.on("exit", () => {
    for (const site of sites.values()) if (site.state === "running") killGroup(site.child, "SIGKILL");
  });
}

/** True while a website started by this manager is still going (installing, starting or running). */
export function isManagedSiteRunning(branch: string): boolean {
  return sites.get(branch)?.state === "running";
}

export type DemoLiveState = {
  /** Something is answering on the demo's port. */
  running: boolean;
  /** Started by this manager and still going, so it can be stopped here. */
  managed: boolean;
  /** Started here, but not answering yet. */
  starting: boolean;
  /** Part of starting: the packages are being installed before the website starts. */
  installing: boolean;
  /** Stop was pressed and the process hasn't finished exiting. */
  stopping: boolean;
  /** Started here and then ended by itself. */
  crashed: boolean;
  output: string;
};

/** Everything the dashboard needs to show each demo's current state. Keyed by branch. */
export async function demoLiveStates(): Promise<Record<string, DemoLiveState>> {
  const demos = await listDemos();
  const out: Record<string, DemoLiveState> = {};
  for (const demo of demos) {
    const site = sites.get(demo.branch);
    const managed = site?.state === "running";
    const stopping = managed && !!site?.stopRequested;
    out[demo.branch] = {
      running: demo.running,
      managed,
      starting: managed && !stopping && !demo.running,
      installing: managed && !stopping && site?.phase === "installing",
      stopping,
      crashed: site?.state === "failed",
      output: site ? clean(site.rawOutput, site.secrets).slice(-VIEW_OUTPUT) : "",
    };
  }
  return out;
}

async function findDemo(branch: unknown): Promise<Demo | null> {
  if (typeof branch !== "string" || !branch || branch === "(no branch)") return null;
  return (await listDemos()).find((d) => d.branch === branch) ?? null;
}

async function isRegularFile(file: string): Promise<boolean> {
  try {
    return (await lstat(file)).isFile();
  } catch {
    return false;
  }
}

/**
 * Runs the current phase's command: `yarn install`, or `yarn dev`. When the install finishes cleanly
 * the website is started right after it, in the same folder. No shell, fixed commands.
 */
function runPhase(site: Site, cwd: string) {
  const args = site.phase === "installing" ? ["install"] : ["dev"];
  // detached gives it its own process group so Stop can end all of it.
  const child = spawn("yarn", args, { cwd, env: cleanEnv(), detached: true, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  site.child = child;
  const append = (chunk: Buffer) => {
    site.rawOutput = (site.rawOutput + chunk.toString("utf8")).slice(-MAX_OUTPUT);
  };
  child.stdout?.on("data", append);
  child.stderr?.on("data", append);
  const timer =
    site.phase === "installing"
      ? setTimeout(() => {
          site.rawOutput += "\nThe install took too long and was stopped.\n";
          killGroup(child, "SIGKILL");
        }, INSTALL_TIMEOUT_MS)
      : undefined;
  timer?.unref();
  child.once("error", (error) => {
    clearTimeout(timer);
    site.state = "failed";
    site.endedAt = Date.now();
    site.rawOutput += (error as NodeJS.ErrnoException).code === "ENOENT" ? "\nYarn wasn't found on this computer.\n" : "\nThe command couldn't be started.\n";
  });
  child.once("close", (code) => {
    clearTimeout(timer);
    if (site.phase === "installing") void invalidateDiskUsage(cwd); // the packages were just (partly) installed
    if (site.state !== "running") return;
    if (site.phase === "installing" && code === 0 && !site.stopRequested) {
      site.phase = "dev";
      site.rawOutput += "\n— Packages installed. Starting the website —\n";
      runPhase(site, cwd);
      return;
    }
    site.endedAt = Date.now();
    site.state = site.stopRequested ? "stopped" : "failed";
  });
}

export async function startDemoSite(branch: unknown): Promise<{ ok: boolean; message: string }> {
  const demo = await findDemo(branch);
  if (!demo) return { ok: false, message: "That demo wasn't found. Refresh the page." };
  if (demo.broken) return { ok: false, message: "Git can't find this demo's folder." };
  if (!demo.port) return { ok: false, message: "This demo has no port in its settings file." };

  if (sites.get(demo.branch)?.state === "running") return { ok: true, message: "It's already starting or running." };
  if (isFreeingSpace(demo.path)) return { ok: false, message: "Disk space is being freed in this demo. Wait until that is finished." };
  if (demo.running) return { ok: false, message: `Something is already running on port ${demo.port}. It wasn't started here, so stop it where you started it.` };
  if ([...sites.values()].filter((s) => s.state === "running").length >= MAX_RUNNING) {
    return { ok: false, message: `${MAX_RUNNING} demos are running already. Stop one first.` };
  }

  if (!(await isRegularFile(path.join(demo.path, ".env")))) return { ok: false, message: "This demo has no settings file (.env)." };
  // Packages missing? Then Start installs them first (`yarn install`), and the website follows by itself.
  const needsInstall = !(await stat(path.join(demo.path, "node_modules", "next", "package.json")).then((i) => i.isFile(), () => false));

  const site: Site = {
    state: "running",
    startedAt: Date.now(),
    rawOutput: "",
    phase: needsInstall ? "installing" : "dev",
    secrets: await readEnvSecrets(demo.path, ["ADMIN_PASSWORD", "MARK_TOOLS_TOKEN"]),
  };
  sites.set(demo.branch, site);
  runPhase(site, demo.path);

  console.info("[demo-sites] start requested"); // never the demo's name: it can identify a customer
  return {
    ok: true,
    message: needsInstall
      ? "The packages aren't installed yet, so they're being installed first. The website starts by itself afterwards."
      : "Starting. The first page can take up to a minute to appear.",
  };
}

export async function stopDemoSite(branch: unknown): Promise<{ ok: boolean; message: string }> {
  const demo = await findDemo(branch);
  if (!demo) return { ok: false, message: "That demo wasn't found. Refresh the page." };
  const site = sites.get(demo.branch);
  if (!site || site.state !== "running") {
    return demo.running
      ? { ok: false, message: "This website wasn't started here, so it can't be stopped here. Stop it where you started it." }
      : { ok: true, message: "It isn't running." };
  }
  site.stopRequested = true;
  killGroup(site.child, "SIGTERM");
  setTimeout(() => site.state === "running" && killGroup(site.child, "SIGKILL"), 5_000).unref();
  console.info("[demo-sites] stop requested");
  return { ok: true, message: "Stopping…" };
}
