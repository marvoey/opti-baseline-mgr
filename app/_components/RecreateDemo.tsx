"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { pickEnvFileAction, recreateDemoAction } from "../actions";
import { suggestBranch, type RecreateErrors } from "@/lib/demo-fields";
import type { EnvInfo } from "@/lib/env-picker";
import type { RecreatableBranch, RecreateSummary } from "@/lib/demo-recreate";
import { JobProgress, Log, isRunning } from "./JobParts";
import { useJobs } from "./useJobs";
import s from "../home.module.css";

type Shown = { branch: string; name: string; prefix: string; opp: string };
type Props = { branches: RecreatableBranch[]; initialEnvPath: string | null; initialInfo: EnvInfo };

/**
 * Recreate a demo's folder for a branch that already exists: pick the branch and the .env file to copy the shared settings
 * from, preview, then create. The preview changes nothing; creating only works for the exact values just previewed
 * (the server enforces that too). The settings' values are never shown, only their names.
 */
export default function RecreateDemo({ branches, initialEnvPath, initialInfo }: Props) {
  const router = useRouter();
  const uid = useId();
  const { data, refresh } = useJobs();
  const [pending, startTransition] = useTransition();
  const first = branches[0].branch;
  const [values, setValues] = useState({ branch: first, name: initialInfo.siteName, prefix: "", opp: "" });
  const [nameEdited, setNameEdited] = useState(false);
  const [oppEdited, setOppEdited] = useState(false);
  // What the chosen file says. A box for the prefix or the opportunity folder only shows when the file can't say.
  const [info, setInfo] = useState<EnvInfo>(initialInfo);
  const [errors, setErrors] = useState<RecreateErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [envPath, setEnvPath] = useState<string | null>(initialEnvPath);
  const [previewed, setPreviewed] = useState<{ shown: Shown; envPath: string; summary: RecreateSummary } | null>(null);
  const [createdFor, setCreatedFor] = useState<string | null>(null);

  const install = data?.jobs["recreate-install"];
  const installing = isRunning(install);
  const [pickingFile, startPicking] = useTransition();
  const busy = pending || installing || pickingFile;

  // What is sent: typed values only where the file can't say. The folder starts as the branch name.
  const needPrefix = !!envPath && !info.prefix;
  const needOpp = !!envPath && !info.opp;
  const shown: Shown = { branch: values.branch, name: values.name, prefix: needPrefix ? values.prefix : "", opp: needOpp ? (oppEdited ? values.opp : suggestBranch(values.branch)) : "" };
  const current = envPath && shown.name.trim() && (!needPrefix || shown.prefix.trim()) && (!needOpp || shown.opp.trim()) ? shown : undefined;
  const previewOk = !!previewed && previewed.envPath === envPath && JSON.stringify(previewed.shown) === JSON.stringify(current);
  const done = createdFor !== null && createdFor === values.branch && install?.state === "passed";

  // The moment the packages are installed, refresh so the dashboard behind this page knows about the new demo.
  const wasDone = useRef(false);
  useEffect(() => {
    if (done && !wasDone.current) router.refresh();
    wasDone.current = done;
  }, [done, router]);

  const setBranch = (branch: string) => {
    setErrors((prev) => ({ ...prev, branch: undefined }));
    setValues((prev) => ({ ...prev, branch }));
  };
  const setTyped = (key: "prefix" | "opp", value: string) => {
    if (key === "opp") setOppEdited(true);
    setErrors((prev) => ({ ...prev, [key]: undefined }));
    setValues((prev) => ({ ...prev, [key]: value }));
  };
  const setName = (name: string) => {
    setNameEdited(true);
    setErrors((prev) => ({ ...prev, name: undefined }));
    setValues((prev) => ({ ...prev, name }));
  };

  // The computer's own file dialog opens (the page can't learn a file's full path itself, the manager can).
  const browse = () =>
    startPicking(async () => {
      const result = await pickEnvFileAction();
      if (result.ok && result.path) {
        setEnvPath(result.path);
        // A new file starts the Site name from its own SITE_NAME, unless the person has typed a name.
        if (result.info) {
          setInfo(result.info);
          if (result.info.siteName && !nameEdited) setValues((prev) => ({ ...prev, name: result.info?.siteName ?? prev.name }));
        }
        setErrors((prev) => ({ ...prev, envFile: undefined }));
      } else if (result.message !== "No file was chosen.") {
        setErrors((prev) => ({ ...prev, envFile: result.message }));
      }
    });

  const run = (mode: "preview" | "create") =>
    startTransition(async () => {
      const result = await recreateDemoAction(mode, shown);
      setErrors(result.errors ?? {});
      setProblems(result.problems ?? []);
      setMessage(result.ok ? null : result.message);
      if (mode === "preview") setPreviewed(result.ok && result.summary && current && envPath ? { shown: current, envPath, summary: result.summary } : null);
      // The folder and .env exist once the server says so, even if starting the install then failed.
      if (mode === "create" && (result.ok || result.message.startsWith("The folder and settings file are ready"))) {
        setCreatedFor(values.branch);
        setPreviewed(null);
      }
      await refresh();
    });

  const field = (key: "branch" | "envFile" | "name" | "prefix" | "opp", label: string, num: number, hint: string, control: React.ReactNode) => (
    <div className={s.field}>
      <label htmlFor={`${uid}-${key}`} className={s.fieldLabel}>
        <span className={s.fieldNum}>{num}</span>
        {label}
      </label>
      {control}
      {errors[key] && (
        <p id={`${uid}-${key}-error`} className={s.fieldError} role="alert">
          {errors[key]}
        </p>
      )}
      <p id={`${uid}-${key}-hint`} className={s.fieldWhere}>
        {hint}
      </p>
    </div>
  );
  const aria = (key: "branch" | "envFile" | "name" | "prefix" | "opp") => ({
    id: `${uid}-${key}`,
    name: key,
    disabled: busy,
    "aria-invalid": errors[key] ? (true as const) : undefined,
    "aria-describedby": `${uid}-${key}-hint ${errors[key] ? `${uid}-${key}-error` : ""}`.trim(),
  });

  const summary = previewOk ? previewed.summary : null;

  return (
    <section className={s.status} aria-labelledby="recreate-title">
      <div className={s.eyebrow}>Recreate a demo</div>
      <h1 id="recreate-title" className={s.statusTitle}>
        Recreate a demo from an existing branch
      </h1>
      <p className={s.statusPath}>
        Use this when the branch already exists but its folder isn&apos;t on this computer. It makes the folder and a settings file, and installs the packages. It doesn&apos;t change your CMS.
      </p>

      <form
        className={s.envForm}
        autoComplete="off"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (current && !busy) run("preview");
        }}
      >
        {field(
          "branch",
          "Branch",
          1,
          "Branches of the base code that have no demo folder here. “GitHub” means it only exists online and gets a local copy.",
          <select {...aria("branch")} className={`${s.input} ${errors.branch ? s.inputError : ""}`} value={values.branch} onChange={(e) => setBranch(e.target.value)}>
            {branches.map((b) => (
              <option key={b.branch} value={b.branch}>
                {b.branch} ({b.where})
              </option>
            ))}
          </select>,
        )}
        {field(
          "envFile",
          "Copy the settings from",
          2,
          "Choose the .env file with the Browse button. It must be a file named exactly .env, from anywhere on your computer. Its shared settings (CMS and Graph credentials and so on) are copied. Its site name starts the Site name box, and its prefix is used for this demo too (you're asked for it only if the file has none); its port, address and passwords are not. The file is only read by this manager on your computer.",
          <div className={s.formActions}>
            <input {...aria("envFile")} type="text" readOnly className={`${s.input} ${errors.envFile ? s.inputError : ""}`} value={envPath ?? ""} placeholder="No file chosen" title={envPath ?? undefined} />
            <button type="button" className={s.button} disabled={busy} onClick={browse}>
              {pickingFile ? "Waiting for the dialog…" : "Browse…"}
            </button>
          </div>
        )}

        {field(
          "name",
          "Site name",
          3,
          "The name this demo has in the CMS. It starts as the file's SITE_NAME and you can change it.",
          <input {...aria("name")} type="text" className={`${s.input} ${errors.name ? s.inputError : ""}`} value={values.name} placeholder="Acme Corp" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={80} onChange={(e) => setName(e.target.value)} />,
        )}

        {needPrefix &&
          field(
            "prefix",
            "Content type prefix",
            4,
            "The file has no usable SITE_PREFIX, so enter it. It's the prefix this demo's content types already start with in the CMS: two to twelve letters or numbers, starting with a letter.",
            <input {...aria("prefix")} type="text" className={`${s.input} ${errors.prefix ? s.inputError : ""}`} value={values.prefix} placeholder="Acme" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={80} onChange={(e) => setTyped("prefix", e.target.value)} />,
          )}
        {needOpp &&
          field(
            "opp",
            "Opportunity folder",
            needPrefix ? 5 : 4,
            "The file isn't in an opti-baseline-… folder, so the opportunity folder can't be read from where it is. Enter the folder that will hold the demo. It's created if it doesn't exist.",
            <input {...aria("opp")} type="text" className={`${s.input} ${errors.opp ? s.inputError : ""}`} value={shown.opp} placeholder="acme" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={80} onChange={(e) => setTyped("opp", e.target.value)} />,
          )}

        <div className={s.formActions}>
          <button type="submit" className={s.button} disabled={busy || !current}>
            Preview
          </button>
          <button type="button" className={`${s.button} ${s.buttonPrimary}`} disabled={busy || !previewOk} onClick={() => run("create")}>
            {pending && previewOk ? "Creating…" : "Recreate the demo"}
          </button>
        </div>
      </form>

      {message && (
        <p className={s.cloneNote} role="alert">
          {message}
        </p>
      )}
      {problems.length > 0 && (
        <div className={s.runStep}>
          <p className={s.runResult}>This can&apos;t be created yet. Nothing was changed.</p>
          <ul className={s.planList}>
            {problems.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      {summary && (
        <div className={s.runStep}>
          <h3>Preview</h3>
          <p className={s.runResult}>Ready to go. Nothing has been created yet. Recreating this demo will:</p>
          <ul className={s.planList}>
            <li>
              Make the folder <code>{summary.folder}</code> on the branch <code>{summary.branch}</code> ({summary.where === "GitHub" ? "a local copy of the branch on GitHub" : "the branch on this computer"})
            </li>
            <li>
              Call it “{summary.siteName}” with the content type prefix {summary.prefix}, in the opportunity folder <code>{summary.opp}</code> (named from {summary.oppFrom})
            </li>
            <li>
              Use the address http://localhost:{summary.port}. {summary.portNote}
            </li>
            <li>
              Write a settings file: {summary.copied.length} shared settings copied from the file you chose, and the site&apos;s own settings filled in ({summary.added.join(", ")})
            </li>
            <li>New random values for {summary.regenerated.join(" and ")}</li>
            <li>Install the packages (this can take a few minutes)</li>
          </ul>
        </div>
      )}

      {createdFor === values.branch && install && (
        <div className={s.runStep}>
          <h3>{done ? "Your demo is ready" : "Installing"}</h3>
          {installing && (
            <>
              <p className={s.runResult}>The folder and settings file are ready. Installing the packages can take a few minutes. You can leave this page: it keeps going.</p>
              <JobProgress job={install} />
            </>
          )}
          {done && (
            <>
              <p className={s.runResult}>Done. The folder, settings and packages are in place. Nothing was committed and your CMS wasn&apos;t changed.</p>
              <div className={s.formActions}>
                <Link href="/" className={`${s.button} ${s.buttonPrimary} ${s.linkButton}`}>
                  See it on the dashboard
                </Link>
              </div>
            </>
          )}
          {!installing && !done && <p className={s.runResult}>The folder and settings file are ready, but the packages didn&apos;t install. Run yarn install in the demo&apos;s folder, or open the output below.</p>}
          <Log job={install} />
        </div>
      )}
    </section>
  );
}
