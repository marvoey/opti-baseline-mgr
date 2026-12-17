/**
 * The rules for changing a value in a demo's .env file. Pure (no Node imports) so the form in the browser
 * and the server use the very same checks. The server never trusts the browser: it checks again before writing.
 *
 * A value goes onto one `KEY=value` line, so the one hard rule is that it can't contain a line break
 * (or any other control character): that is what would let it add a second setting to the file.
 */
import { ENV_FIELDS, checkEnvValue, type EnvFieldKey } from "./env-fields";

export const MAX_ENV_VALUE = 2000;
export const MAX_ENV_CHANGES = 500;
const CONTROL = /[\u0000-\u0008\u000a-\u001f\u007f]/; // a tab is allowed, nothing else below a space

const FIELD_KEYS = new Set<string>(ENV_FIELDS.map((f) => f.key));

/**
 * Turns a pasted address into one that is safe to show as a link: http or https only (never
 * `javascript:` and the like), no username or password, no more than a sane length. Otherwise null.
 */
export function safeWebUrl(raw: string): string | null {
  const text = raw.trim();
  if (!text || text.length > 300) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname) return null;
    url.username = "";
    url.password = "";
    return url.href;
  } catch {
    return null;
  }
}

/** True when the text has a username or password in the address. */
function hasLogin(text: string): boolean {
  try {
    const url = new URL(text);
    return !!url.username || !!url.password;
  } catch {
    return false;
  }
}

/** Returns the value to write, or an error in plain words. Never repeats the value itself. */
export function checkDemoEnvValue(key: string, raw: unknown): { value: string } | { error: string } {
  if (typeof raw !== "string") return { error: "This value is missing." };
  if (raw.length > MAX_ENV_VALUE) return { error: `That's too long (the limit is ${MAX_ENV_VALUE} characters).` };
  if (CONTROL.test(raw)) return { error: "This can't contain line breaks or other control characters." };

  // The four settings the manager knows about keep their stricter rules.
  if (FIELD_KEYS.has(key)) return checkEnvValue(key as EnvFieldKey, raw);

  const value = raw.trim();
  if (key === "PORT") {
    const port = Number(value);
    return /^\d+$/.test(value) && port >= 1024 && port <= 65535 ? { value } : { error: "Use a whole number from 1024 to 65535." };
  }
  if (key === "DEPLOYED_URL" && value !== "") {
    if (hasLogin(value)) return { error: "The address can't contain a user name or password." };
    if (!safeWebUrl(value)) return { error: "Use a web address that starts with https:// (or http://)." };
  }
  return { value };
}
