/**
 * The values a person pastes into the form, and the rules for them.
 *
 * Pure (no Node imports) so the browser can give instant feedback and the server can enforce
 * the very same rules. The server never trusts the browser: it validates again before writing.
 *
 * These values end up in a `.env` file, one `KEY=value` per line. So the rules are an allow-list:
 * a value can't contain a newline, a space, a quote or a `#`, which means it can't add a second
 * setting to the file or change how its own line is read.
 */

export type EnvFieldKey =
  | "OPTIMIZELY_CMS_URL"
  | "OPTIMIZELY_GRAPH_SINGLE_KEY"
  | "OPTIMIZELY_CMS_CLIENT_ID"
  | "OPTIMIZELY_CMS_CLIENT_SECRET";

export type EnvField = {
  key: EnvFieldKey;
  label: string;
  /** Shown as dots until the person chooses to show it. */
  secret: boolean;
  placeholder: string;
  /** Where to find this value in the CMS, in plain words. */
  where: string;
};

export const ENV_FIELDS: readonly EnvField[] = [
  {
    key: "OPTIMIZELY_CMS_URL",
    label: "Your CMS address",
    secret: false,
    placeholder: "https://app-yourcompany.cms.optimizely.com",
    where:
      "Open your CMS in your browser and copy the address from the address bar. It starts with https://app- and ends with .cms.optimizely.com.",
  },
  {
    key: "OPTIMIZELY_GRAPH_SINGLE_KEY",
    label: "Single key",
    secret: true,
    placeholder: "Paste the Single key",
    where:
      "In the CMS: Settings → API Keys → Delivery Keys → Render Content → Single key. It's already there, so you only copy it.",
  },
  {
    key: "OPTIMIZELY_CMS_CLIENT_ID",
    label: "Client ID",
    secret: false,
    placeholder: "Paste the Client ID",
    where:
      "In the CMS: Settings → API Keys → Manage Content → Create API Key. Name it something like yourname-demo-manager. The Client ID appears in the “Save your Secret” window.",
  },
  {
    key: "OPTIMIZELY_CMS_CLIENT_SECRET",
    label: "Secret",
    secret: true,
    placeholder: "Paste the Secret",
    where:
      "In the same “Save your Secret” window as the Client ID. The CMS shows it only once, so don't click Done until you've pasted it here.",
  },
] as const;

export type EnvValues = Record<EnvFieldKey, string>;
export type EnvErrors = Partial<Record<EnvFieldKey, string>>;

// Keys and secrets from the CMS are plain letters, digits and a few symbols. Anything else
// (spaces, quotes, `#`, `$`, backslashes, line breaks) is rejected rather than escaped.
const TOKEN = /^[A-Za-z0-9._~+/=-]{8,256}$/;
const OPTIMIZELY_HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.optimizely\.com$/;
const EXAMPLE_HOST = "your-instance.cms.optimizely.com"; // the placeholder in .env.example

/** What pasting usually adds: spaces, a line break, or a pair of quote marks around the value. */
export function cleanPasted(value: string): string {
  let v = value.trim();
  if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v[v.length - 1] === v[0]) v = v.slice(1, -1).trim();
  return v;
}

/** Returns the cleaned value, or an error message in plain words. Never repeats the value itself. */
export function checkEnvValue(key: EnvFieldKey, raw: unknown): { value: string } | { error: string } {
  if (typeof raw !== "string") return { error: "This value is missing." };
  const value = cleanPasted(raw);
  if (value === "") return { error: "Paste a value here." };

  if (key === "OPTIMIZELY_CMS_URL") {
    let url: URL;
    try {
      url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`);
    } catch {
      return { error: "That doesn't look like a web address." };
    }
    if (url.protocol !== "https:") return { error: "The address must start with https://." };
    if (url.username || url.password) return { error: "The address can't contain a user name or password." };
    if (url.port) return { error: "Leave out the port number." };
    const host = url.hostname.toLowerCase();
    if (host === EXAMPLE_HOST) return { error: "That's the example address from the template. Paste your own CMS address." };
    if (!OPTIMIZELY_HOST.test(host)) return { error: "The address must end with .optimizely.com." };
    return { value: `https://${host}/` };
  }

  if (!TOKEN.test(value)) {
    return {
      error:
        value.length < 8
          ? "That looks too short. Copy the whole value."
          : "This has characters that aren't allowed, such as spaces, quote marks or line breaks. Copy just the value.",
    };
  }
  return { value };
}

/** Checks the given keys (all four by default). Anything not asked for is ignored, even if it was posted. */
export function validateEnvValues(
  raw: Partial<Record<EnvFieldKey, unknown>>,
  keys: readonly EnvFieldKey[] = ENV_FIELDS.map((f) => f.key),
): { values: Partial<EnvValues> } | { errors: EnvErrors } {
  const values: Partial<EnvValues> = {};
  const errors: EnvErrors = {};
  for (const key of keys) {
    const result = checkEnvValue(key, raw[key]);
    if ("error" in result) errors[key] = result.error;
    else values[key] = result.value;
  }
  return Object.keys(errors).length ? { errors } : { values };
}

/** True when a value already in the .env file counts as filled in (not empty, not the template's example address). */
export function isFilledEnvValue(key: EnvFieldKey, rawValue: string): boolean {
  const value = cleanPasted(rawValue);
  if (value === "") return false;
  return !(key === "OPTIMIZELY_CMS_URL" && value.toLowerCase().includes(EXAMPLE_HOST));
}
