"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { startDemoAction, stopJobAction } from "../actions";
import { DEMO_FIELDS, checkDemoValue, sameDemo, suggestBranch, suggestPrefix, validateDemo, type DemoErrors, type DemoField, type DemoInput } from "@/lib/demo-fields";
import type { JobSnapshot } from "@/lib/jobs";
import { JobProgress, Log, isRunning } from "./JobParts";
import { useJobs } from "./useJobs";
import s from "../home.module.css";

type Values = Record<DemoField, string>;
const EMPTY: Values = { name: "", branch: "", prefix: "", opp: "" };

/** Pulls the two facts worth showing out of the script's plan. The rest stays in the output. */
function readPlan(output: string) {
  const folder = /^\s*worktree\s+(\S.*?)(?:\s{2,}\(.*\))?\s*$/m.exec(output)?.[1];
  const port = /^\s*port\s+(\d{4,5})\b/m.exec(output)?.[1];
  return { folder, port };
}

/**
 * Create a demo: fill in four boxes, preview what would happen, then create it. The preview changes nothing;
 * the create button only works for the exact values that were just previewed (the server enforces that too).
 */
export default function CreateDemo() {
  const router = useRouter();
  const uid = useId();
  const { data, refresh } = useJobs();
  const [pending, startTransition] = useTransition();
  const [values, setValues] = useState<Values>(EMPTY);
  // Once someone types in a box themselves, we stop filling it in for them.
  const [edited, setEdited] = useState<Partial<Record<DemoField, boolean>>>({});
  const [touched, setTouched] = useState<Partial<Record<DemoField, boolean>>>({});
  const [serverErrors, setServerErrors] = useState<DemoErrors>({});
  const [message, setMessage] = useState<string | null>(null);

  const dry = data?.jobs["demo-dry"];
  const create = data?.jobs["demo-create"];
  const running = isRunning(dry) || isRunning(create);
  const busy = pending || running;

  // The form's boxes live only in this page. After a refresh or coming back later they are empty, but a job may
  // still be running on the server, so show (and match against) the values it was started with.
  const runningDemo = create && isRunning(create) ? create.demo : dry && isRunning(dry) ? dry.demo : undefined;
  const formEmpty = !values.name && !values.branch && !values.prefix && !values.opp;
  const shown: Values = formEmpty && runningDemo ? runningDemo : values;

  const checked = validateDemo(shown);
  const current: DemoInput | undefined = checked.ok ? checked.value : undefined;

  const previewForThis = !!dry && sameDemo(dry.demo, current);
  const previewOk = previewForThis && dry.state === "passed" && dry.summary === "demo-preview-ok";
  const createForThis = !!create && sameDemo(create.demo, current);
  const created = createForThis && create.state === "passed";
  const unfinished = createForThis && (create.state === "failed" || create.state === "timeout" || create.state === "stopped") && create.summary !== "demo-blocked";

  // The moment the demo is created, refresh so the dashboard behind this page knows about it.
  const wasCreated = useRef(false);
  useEffect(() => {
    if (created && !wasCreated.current) router.refresh();
    wasCreated.current = created;
  }, [created, router]);

  const setField = (key: DemoField, value: string) => {
    setServerErrors((prev) => ({ ...prev, [key]: undefined }));
    setValues((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "name") {
        if (!edited.branch) next.branch = suggestBranch(value);
        if (!edited.prefix) next.prefix = suggestPrefix(value);
      }
      if ((key === "name" || key === "branch") && !edited.opp) next.opp = next.branch;
      return next;
    });
  };

  const errorFor = (key: DemoField): string | undefined => {
    if (serverErrors[key]) return serverErrors[key];
    if (!touched[key]) return undefined;
    const result = checkDemoValue(key, shown[key]);
    return "error" in result ? result.error : undefined;
  };

  const run = (mode: "preview" | "create" | "resume") =>
    startTransition(async () => {
      const result = await startDemoAction(mode, values);
      setServerErrors(result.errors ?? {});
      setMessage(result.ok ? null : result.message);
      await refresh();
    });

  const stop = () =>
    startTransition(async () => {
      await stopJobAction("demo-create");
      await refresh();
    });

  const reset = () => {
    setValues(EMPTY);
    setEdited({});
    setTouched({});
    setServerErrors({});
    setMessage(null);
  };

  const plan = previewOk ? readPlan(dry.output) : null;
  const problems = (job: JobSnapshot | null | undefined) => (job?.problems?.length ? job.problems : null);
  const previewProblems = previewForThis ? problems(dry) : null;
  const createProblems = createForThis ? problems(create) : null;

  return (
    <section className={s.status} aria-labelledby="create-title">
      <div className={s.eyebrow}>New demo</div>
      <h1 id="create-title" className={s.statusTitle}>
        Create a demo
      </h1>
      <p className={s.statusPath}>
        Fill in the four boxes and preview. The preview shows what will be created and changes nothing. Then create the demo.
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
        {DEMO_FIELDS.map(({ key, label, hint, placeholder }, index) => {
          const error = errorFor(key);
          const id = `${uid}-${key}`;
          return (
            <div key={key} className={s.field}>
              <label htmlFor={id} className={s.fieldLabel}>
                <span className={s.fieldNum}>{index + 1}</span>
                {label}
              </label>
              <input
                id={id}
                name={key}
                type="text"
                className={`${s.input} ${error ? s.inputError : ""}`}
                value={shown[key]}
                placeholder={placeholder}
                disabled={busy}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={80}
                aria-invalid={error ? true : undefined}
                aria-describedby={`${id}-hint ${error ? `${id}-error` : ""}`.trim()}
                onChange={(e) => {
                  if (key !== "name") setEdited((prev) => ({ ...prev, [key]: true }));
                  setField(key, e.target.value);
                }}
                onBlur={() => setTouched((prev) => ({ ...prev, [key]: true }))}
              />
              {error && (
                <p id={`${id}-error`} className={s.fieldError} role="alert">
                  {error}
                </p>
              )}
              <p id={`${id}-hint`} className={s.fieldWhere}>
                {hint}
              </p>
            </div>
          );
        })}

        <div className={s.formActions}>
          <button type="submit" className={s.button} disabled={busy || !current}>
            {isRunning(dry) ? "Previewing…" : "Preview"}
          </button>
          <button type="button" className={`${s.button} ${s.buttonPrimary}`} disabled={busy || !previewOk || created} onClick={() => run("create")}>
            {isRunning(create) ? "Creating…" : "Create the demo"}
          </button>
          {isRunning(create) && (
            <button type="button" className={s.button} disabled={pending} onClick={stop}>
              Stop
            </button>
          )}
        </div>
      </form>

      {message && (
        <p className={s.cloneNote} role="alert">
          {message}
        </p>
      )}

      {previewForThis && (
        <div className={s.runStep}>
          <h3>Preview</h3>
          {previewOk && (
            <>
              <p className={s.runResult}>Ready to go. Nothing has been created yet. Creating this demo will add:</p>
              <ul className={s.planList}>
                <li>A start page, an asset folder and an application named “{dry.demo?.name}” in your CMS</li>
                {plan?.port && <li>A website address of http://localhost:{plan.port}</li>}
                {plan?.folder && (
                  <li>
                    A git branch and folder: <code>{plan.folder}</code>
                  </li>
                )}
                <li>A settings file for the demo, then its packages (this can take a few minutes)</li>
              </ul>
            </>
          )}
          {previewProblems && (
            <>
              <p className={s.runResult}>This can&apos;t be created yet. Nothing was changed.</p>
              <ul className={s.planList}>
                {previewProblems.map((problem, i) => (
                  <li key={i}>{problem}</li>
                ))}
              </ul>
            </>
          )}
          {!previewOk && !previewProblems && !isRunning(dry) && dry.state !== "passed" && (
            <p className={s.runResult}>
              {dry.state === "timeout" ? "That took too long and was stopped. Check your internet connection and try again." : "The preview didn't work. Open the output to see why."}
            </p>
          )}
          {isRunning(dry) && <JobProgress job={dry} />}
          <Log job={dry} />
        </div>
      )}

      {createForThis && (
        <div className={s.runStep}>
          <h3>{created ? "Your demo is ready" : "Creating"}</h3>
          {isRunning(create) && (
            <>
              <p className={s.runResult}>Still working. You can leave this page or refresh it: the demo keeps being created, and this view comes back when you return. The packages step can take a few minutes.</p>
              <JobProgress job={create} />
            </>
          )}
          {created && (
            <>
              <p className={s.runResult}>
                Done. “{create.demo?.name}” is in your CMS and on your computer. Nothing was deployed or committed.
              </p>
              <div className={s.formActions}>
                <Link href="/" className={`${s.button} ${s.buttonPrimary} ${s.linkButton}`}>
                  See it on the dashboard
                </Link>
                <button type="button" className={`${s.button} ${s.linkButton}`} onClick={reset}>
                  Create another demo
                </button>
              </div>
            </>
          )}
          {createProblems && (
            <>
              <p className={s.runResult}>This wasn&apos;t created. Nothing was changed.</p>
              <ul className={s.planList}>
                {createProblems.map((problem, i) => (
                  <li key={i}>{problem}</li>
                ))}
              </ul>
            </>
          )}
          {unfinished && (
            <>
              <p className={s.runResult}>
                {create.state === "stopped" ? "It was stopped before it finished." : create.state === "timeout" ? "It took too long and was stopped." : "It didn't finish."}{" "}
                Some parts may already exist. That&apos;s fine: trying again carries on where it stopped and doesn&apos;t duplicate anything.
              </p>
              <div className={s.formActions}>
                <button type="button" className={`${s.button} ${s.buttonPrimary}`} disabled={busy} onClick={() => run("resume")}>
                  Try again where it stopped
                </button>
              </div>
            </>
          )}
          <Log job={create} />
        </div>
      )}
    </section>
  );
}
