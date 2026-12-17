/**
 * Reading and changing the settings in a demo's own .env file, from the detail page.
 *
 * Safety, in the same spirit as base-repo.ts:
 *  - The demo's folder comes from git's list of worktrees (the caller looks it up), never from the request.
 *  - Only settings that are already in the file can be changed. Nothing can add a line or a new setting.
 *  - A value can't contain a line break (see demo-env-fields.ts), so it can't turn into a second setting.
 *  - Secret values are never sent to the page. A blank box means "keep what's there".
 *  - Values are never logged, and errors never repeat them.
 *  - Only a normal file of sensible size is touched (never through a symlink), and the new version is
 *    written to a private temporary file and swapped in, so .env is never half written.
 */
import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { replaceEnvFile } from "./base-repo";
import { MAX_ENV_CHANGES, checkDemoEnvValue } from "./demo-env-fields";
import { isSecretSetting } from "./demos";

const MAX_ENV_BYTES = 64 * 1024;
const SETTING = /^(\s*(?:export\s+)?)([A-Za-z_][A-Za-z0-9_.-]*)(\s*=)(.*)$/;

export type EditableSetting = {
  key: string;
  /** What's written after the `=`, exactly. Empty for a secret: those are never sent. */
  value: string;
  secret: boolean;
  /** For a secret: whether the file has a value for it (so the form can say "Set"). */
  hasValue: boolean;
};

export type EnvEditState =
  | { state: "ok"; settings: EditableSetting[] }
  | { state: "missing" }
  | { state: "unavailable" };

export type EnvEditResult = { ok: boolean; message: string; errors?: Record<string, string> };

type Parsed = { lines: string[]; eol: string; index: Map<string, number>; repeated: boolean };

/** Reads the file if it's a normal, reasonably small file. Distinguishes "no file" from "can't use it". */
async function readEnvText(dir: string): Promise<{ text: string } | { missing: true } | { unusable: true }> {
  const file = path.join(dir, ".env");
  try {
    const info = await lstat(file); // lstat: a symlink called .env is not a file we should read or replace
    if (!info.isFile() || info.size > MAX_ENV_BYTES) return { unusable: true };
    return { text: await readFile(file, "utf8") };
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? { missing: true } : { unusable: true };
  }
}

function parse(text: string): Parsed {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const index = new Map<string, number>();
  let repeated = false;
  lines.forEach((line, i) => {
    const match = SETTING.exec(line);
    if (!match) return; // comments, blank lines and anything else are left alone
    if (index.has(match[2])) repeated = true;
    else index.set(match[2], i);
  });
  return { lines, eol, index, repeated };
}

/** The settings the form shows. Secret values stay on the server. */
export async function readDemoEnvForEdit(dir: string): Promise<EnvEditState> {
  const read = await readEnvText(dir);
  if ("missing" in read) return { state: "missing" };
  if ("unusable" in read) return { state: "unavailable" };
  const parsed = parse(read.text);
  if (parsed.repeated) return { state: "unavailable" }; // which of the repeated lines to change isn't ours to guess

  const settings: EditableSetting[] = [];
  for (const [key, i] of parsed.index) {
    const value = SETTING.exec(parsed.lines[i])![4];
    const secret = isSecretSetting(key, value);
    settings.push({ key, value: secret ? "" : value, secret, hasValue: value.trim() !== "" });
  }
  return { state: "ok", settings };
}

const busy = new Set<string>(); // one save at a time per demo

/**
 * Changes the given settings. `changes` is untrusted: each key must already be in the file and each
 * value must pass the same rules as the form. Either every change is written or none is.
 */
export async function updateDemoEnvValues(dir: string, changes: Record<string, unknown>): Promise<EnvEditResult> {
  if (busy.has(dir)) return { ok: false, message: "A save is already running. Try again in a moment." };
  busy.add(dir);
  try {
    const entries = Object.entries(changes ?? {});
    if (entries.length === 0) return { ok: true, message: "Nothing to change." };
    if (entries.length > MAX_ENV_CHANGES) return { ok: false, message: "Too many changes at once." };

    const read = await readEnvText(dir);
    if ("missing" in read) return { ok: false, message: "This demo has no .env file to change." };
    if ("unusable" in read) return { ok: false, message: "The .env file isn't a normal settings file, so it wasn't changed." };
    const parsed = parse(read.text);
    if (parsed.repeated) return { ok: false, message: "A setting appears more than once in the file. Remove the extra lines by hand first." };

    const errors: Record<string, string> = {};
    const writes: [number, string][] = [];
    for (const [key, raw] of entries) {
      const at = parsed.index.get(key);
      if (at === undefined) return { ok: false, message: "That setting isn't in the file. Refresh the page and try again." };
      const checked = checkDemoEnvValue(key, raw);
      if ("error" in checked) errors[key] = checked.error;
      else writes.push([at, checked.value]);
    }
    if (Object.keys(errors).length) return { ok: false, message: "Some values need fixing. See the notes under each box.", errors };

    for (const [at, value] of writes) {
      const match = SETTING.exec(parsed.lines[at])!;
      parsed.lines[at] = `${match[1]}${match[2]}${match[3]}${value}`;
    }
    await replaceEnvFile(dir, parsed.lines.join(parsed.eol));
    return { ok: true, message: `Saved. ${writes.length === 1 ? "1 setting was" : `${writes.length} settings were`} updated in .env.` };
  } catch {
    // Deliberately generic: the error text could quote parts of the file.
    return { ok: false, message: "The .env file couldn't be saved. Check that you have permission to write in the demo's folder." };
  } finally {
    busy.delete(dir);
  }
}
