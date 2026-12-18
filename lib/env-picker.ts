/**
 * Choosing the .env file to copy settings from, with the computer's own file dialog.
 *
 * A web page can never learn where a file it was handed lives (browsers hide the path), and the person wants to see
 * the full path. The manager runs on their own computer, so the server opens the system's file dialog instead.
 *
 * Safety:
 *  - The dialog command is fixed. Nothing from a request reaches it.
 *  - The chosen path is kept here, on the server. Later steps (preview, create) read "the chosen file"; a request
 *    can never name a path to read.
 *  - Only a normal file (not a link) named exactly ".env" is accepted, up to a sensible size, and only
 *    when its content looks like a settings file.
 *  - The file's content is never logged or sent to the page. Only its path is returned, so it can be shown.
 */
import { execFile } from "node:child_process";
import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { checkDemoValue } from "./demo-fields";
import { cleanPasted } from "./env-fields";
import { PLATFORM } from "./platform";

const run = promisify(execFile);

export const MAX_ENV_BYTES = 64 * 1024;
const DIALOG_TIMEOUT_MS = 5 * 60_000;
const ENV_NAME = ".env";

// Kept on globalThis so a hot reload in development doesn't forget the choice.
const g = globalThis as unknown as { __demoMgrPickedEnv?: { path: string | null; picking: boolean } };
const state = (g.__demoMgrPickedEnv ??= { path: null, picking: false });

// Windows PowerShell shows the standard Open dialog. TopMost owner so it appears in front of the browser. Runs as an
// encoded command so no quoting can go wrong; the text is a constant.
const POWERSHELL_DIALOG = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Title = 'Choose the .env file to copy the settings from'
$dialog.Filter = '.env files|*.env'
$dialog.CheckFileExists = $true
if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dialog.FileName) }
`;

/** Opens the system's file dialog and returns the path chosen, or null if it was cancelled. Throws if it can't be opened. */
async function openDialog(): Promise<string | null> {
  const options = { timeout: DIALOG_TIMEOUT_MS, windowsHide: false, maxBuffer: 64 * 1024, encoding: "utf8" as const };
  if (PLATFORM === "windows" || PLATFORM === "wsl") {
    const encoded = Buffer.from(POWERSHELL_DIALOG, "utf16le").toString("base64");
    const { stdout } = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand", encoded], options);
    const picked = stdout.trim();
    if (!picked || PLATFORM === "windows") return picked || null;
    // Under WSL the dialog answers with a Windows path (C:\...). Turn it into the path WSL uses for the same file.
    const { stdout: linuxPath } = await run("wslpath", ["-u", "--", picked], { ...options, timeout: 10_000 });
    return linuxPath.trim() || null;
  }
  if (PLATFORM === "mac") {
    const { stdout } = await run("osascript", ["-e", 'POSIX path of (choose file with prompt "Choose the .env file to copy the settings from")'], options);
    return stdout.trim() || null;
  }
  const { stdout } = await run("zenity", ["--file-selection", "--title=Choose the .env file to copy the settings from", "--filename=.env"], options);
  return stdout.trim() || null;
}

/** What the chosen file says about the site itself. Each is "" when the file doesn't say, or says something that can't be used. None is a secret. */
export type EnvInfo = { siteName: string; prefix: string; opp: string };

/** Reads the site's own details from a .env's text and its location, held to the same rules as a new demo. */
export function infoIn(text: string, file: string): EnvInfo {
  const setting = (key: string) => cleanPasted((new RegExp(`^${key}=(.*)$`, "m").exec(text)?.[1] ?? "").replace(/\r$/, ""));
  const usable = (field: "name" | "prefix" | "opp", value: string) => {
    const checked = value ? checkDemoValue(field, value) : null;
    return checked && "value" in checked ? checked.value : "";
  };
  // The file normally sits in <opportunity>/opti-baseline-<branch>/.env: the opportunity folder is the one above the folder it is in.
  const fileFolder = path.dirname(file);
  const oppFromPath = path.basename(fileFolder).startsWith("opti-baseline-") ? path.basename(path.dirname(fileFolder)) : "";
  return { siteName: usable("name", setting("SITE_NAME")), prefix: usable("prefix", setting("SITE_PREFIX")), opp: usable("opp", oppFromPath) };
}

export type PickResult = { ok: boolean; message: string; path?: string; info?: EnvInfo };

/** Checks a path the dialog returned. Returns the file's text, or what's wrong in plain words. */
async function checkFile(file: string): Promise<{ text: string } | { error: string }> {
  if (!path.isAbsolute(file)) return { error: "That isn't a file path." };
  if (path.basename(file) !== ENV_NAME) return { error: 'Choose a file named exactly ".env". Other files are not accepted.' };
  try {
    const info = await lstat(file); // lstat: a link called .env isn't a file we should follow
    if (!info.isFile()) return { error: "That isn't a normal file." };
    if (info.size === 0) return { error: "That file is empty." };
    if (info.size > MAX_ENV_BYTES) return { error: "That file is too big to be a .env file (the limit is 64 KB)." };
    const text = await readFile(file, "utf8");
    if (text.includes("\u0000")) return { error: "That doesn't look like a .env settings file." };
    return { text };
  } catch {
    return { error: "That file couldn't be read." };
  }
}

/** Opens the file dialog and remembers a valid choice. The choice is replaced only by another valid one. */
export async function pickEnvFile(): Promise<PickResult> {
  if (state.picking) return { ok: false, message: "A file dialog is already open. Look for it behind your other windows." };
  state.picking = true;
  try {
    let chosen: string | null;
    try {
      chosen = await openDialog();
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // zenity / osascript exit with 1 when the dialog is cancelled
      if ((error as { code?: unknown }).code === 1) return { ok: false, message: "No file was chosen." };
      if (code === "ENOENT") return { ok: false, message: "This computer has no file dialog the manager can open. Ask IT (IT@optimizely.com) for help." };
      return { ok: false, message: "The file dialog couldn't be opened." };
    }
    if (!chosen) return { ok: false, message: "No file was chosen." };
    const checked = await checkFile(chosen);
    if ("error" in checked) return { ok: false, message: checked.error };
    state.path = chosen;
    return { ok: true, message: "File chosen.", path: chosen, info: infoIn(checked.text, chosen) };
  } finally {
    state.picking = false;
  }
}

/** The chosen file's path, to show on the page. Null if nothing valid was chosen yet. */
export const pickedEnvPath = (): string | null => state.path;

/** What the chosen file says, for filling the page in again after a reload. */
export async function pickedEnvInfo(): Promise<EnvInfo> {
  const read = await readPickedEnv();
  return "text" in read && state.path ? infoIn(read.text, state.path) : { siteName: "", prefix: "", opp: "" };
}

/** Reads the chosen file again (it may have changed since). The content stays on the server. */
export async function readPickedEnv(): Promise<{ text: string } | { error: string }> {
  if (!state.path) return { error: "Choose the .env file to copy the settings from." };
  const checked = await checkFile(state.path);
  return "error" in checked ? { error: `${checked.error} Choose the file again.` } : checked;
}
