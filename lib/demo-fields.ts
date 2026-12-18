/**
 * The four things a new demo needs, and how each one is checked. Pure functions, so the form (for quick
 * feedback) and the server (before anything runs) apply exactly the same rules.
 *
 * The rules are deliberately stricter than the base code's own script. These values end up in a command
 * line (without a shell), a git branch name, a folder name and the CMS, so only plain, boring characters
 * get through. Nothing here can start with "-", so a value can never be read as an option.
 */

export type DemoInput = { name: string; branch: string; prefix: string; opp: string };
export type DemoField = keyof DemoInput;
export type DemoErrors = Partial<Record<DemoField, string>>;

export const DEMO_FIELDS: { key: DemoField; label: string; hint: string; placeholder: string }[] = [
  {
    key: "name",
    label: "Site name",
    hint: "The name shown in the CMS, for the start page, the application and the asset folder.",
    placeholder: "Acme Corp",
  },
  {
    key: "branch",
    label: "Branch name",
    hint: "Lowercase letters, numbers and hyphens. It names the git branch and the folder, and it can't be changed later.",
    placeholder: "acme",
  },
  {
    key: "prefix",
    label: "Content type prefix",
    hint: "Two to twelve letters or numbers, starting with a letter. It starts every content type this demo adds, and it must be new to your CMS.",
    placeholder: "Acme",
  },
  {
    key: "opp",
    label: "Opportunity folder",
    hint: "The folder that holds this demo. It's created if it doesn't exist. Use the same folder for several demos of one customer.",
    placeholder: "acme",
  },
];

const NAME = /^[\p{L}\p{N}][\p{L}\p{N} .,&()-]{0,59}$/u;
const BRANCH = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PREFIX = /^[A-Za-z][A-Za-z0-9]{1,11}$/;
const OPP = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,59}$/;
const RESERVED_BRANCHES = new Set(["main", "master", "head"]);

const collapse = (v: string) => v.replace(/\s+/g, " ").trim();

/** Checks one field. Returns the tidied value, or a plain-language problem. */
export function checkDemoValue(key: DemoField, raw: unknown): { value: string } | { error: string } {
  if (typeof raw !== "string") return { error: "This is required." };
  const value = key === "name" || key === "opp" ? collapse(raw) : raw.trim();
  if (!value) return { error: "This is required." };

  switch (key) {
    case "name":
      return NAME.test(value)
        ? { value }
        : { error: "Use letters, numbers, spaces and . , & ( ) - only, up to 60 characters, starting with a letter or number." };
    case "branch":
      if (value.length < 2 || value.length > 40) return { error: "Use 2 to 40 characters." };
      if (!BRANCH.test(value)) return { error: "Use lowercase letters, numbers and single hyphens only, for example acme or acme-2." };
      if (RESERVED_BRANCHES.has(value)) return { error: "That name is reserved. Pick another." };
      return { value };
    case "prefix":
      return PREFIX.test(value) ? { value } : { error: "Use 2 to 12 letters or numbers, starting with a letter, for example Acme." };
    case "opp":
      if (value.includes("..") || /[. ]$/.test(value) || !OPP.test(value)) {
        return { error: "Use letters, numbers, spaces, dots, hyphens and underscores, up to 60 characters, not ending in a dot or space." };
      }
      return { value };
  }
}

/** Checks all four. Either every value is good, or you get the problem for each bad one. */
export function validateDemo(raw: Record<string, unknown>): { ok: true; value: DemoInput } | { ok: false; errors: DemoErrors } {
  const errors: DemoErrors = {};
  const value = {} as DemoInput;
  for (const { key } of DEMO_FIELDS) {
    const checked = checkDemoValue(key, raw[key]);
    if ("error" in checked) errors[key] = checked.error;
    else value[key] = checked.value;
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}

export const sameDemo = (a: DemoInput | undefined, b: DemoInput | undefined) =>
  !!a && !!b && a.name === b.name && a.branch === b.branch && a.prefix === b.prefix && a.opp === b.opp;

// ── Suggestions, filled in as the person types the site name ─────────────────────────────────

const words = (name: string) => name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").match(/[A-Za-z0-9]+/g) ?? [];

export function suggestBranch(name: string): string {
  return words(name).join("-").toLowerCase().slice(0, 40).replace(/-+$/, "");
}

export function suggestPrefix(name: string): string {
  const [first = "", ...rest] = words(name);
  const word = first.length >= 2 ? first : [first, ...rest].join("");
  const prefix = word.charAt(0).toUpperCase() + word.slice(1, 12);
  return /^[A-Za-z]/.test(prefix) ? prefix : "";
}

export const suggestOpp = suggestBranch;

// ── Recreating a demo folder for a branch that already exists ────────────────────────────────

/** Everything a recreated demo needs. The branch and site name are chosen on the page. The prefix and opportunity folder are read from the chosen .env file (SITE_PREFIX, and where the file is); only when the file can't say, they are typed in. */
export type RecreateInput = { branch: string; name: string; prefix: string; opp: string };
export type RecreateErrors = Partial<Record<"branch" | "envFile" | "name" | "prefix" | "opp", string>>;

export const sameRecreate = (a: RecreateInput | undefined, b: RecreateInput | undefined) =>
  !!a && !!b && a.branch === b.branch && a.name === b.name && a.prefix === b.prefix && a.opp === b.opp;
