"use client";

import Link from "next/link";
import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { getRemovalPlanAction, removeDemoAction } from "../actions";
import type { RemovalPart, RemovalPlan, RemovalResult, RemovalSelection } from "@/lib/demo-remove";
import s from "../home.module.css";

const NONE: RemovalSelection = { local: false, application: false, startPage: false, assetFolder: false };
const OUTCOME = { removed: "Removed", "already-gone": "Already gone", failed: "Failed", skipped: "Not attempted" } as const;

/**
 * The "Remove this demo" button and its dialog. Asking what would be removed is read only. Nothing is deleted until
 * the person ticks what to remove, types the branch name and presses the red button. The server checks everything
 * again, so what this page shows is only a guide.
 */
export default function RemoveDemoModal({ branch, name }: { branch: string; name: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const uid = useId();
  const [loading, startLoading] = useTransition();
  const [removing, startRemoving] = useTransition();
  const [plan, setPlan] = useState<RemovalPlan | null>(null);
  const [selection, setSelection] = useState<RemovalSelection>(NONE);
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<RemovalResult | null>(null);

  const open = () => {
    dialog.current?.showModal();
    startLoading(async () => {
      const next = await getRemovalPlanAction(branch);
      setPlan(next);
      // Start with everything that can be removed ticked, so the person untick what to keep.
      if (next.state === "ok") {
        setSelection({
          local: next.local.state === "will-delete",
          application: next.application.state === "will-delete",
          startPage: next.startPage.state === "will-delete",
          assetFolder: next.assetFolder.state === "will-delete",
        });
      }
    });
  };

  const reset = () => {
    // A removed folder means this page no longer exists: go back to the list. Otherwise show what's left.
    if (result?.localRemoved) router.push("/");
    else if (result) router.refresh();
    setPlan(null);
    setSelection(NONE);
    setTyped("");
    setResult(null);
  };

  const anything = selection.local || selection.application || selection.startPage || selection.assetFolder;
  const confirmed = typed === branch;

  const remove = () =>
    startRemoving(async () => {
      setResult(await removeDemoAction(branch, selection, typed));
    });

  const cmsRow = (key: "application" | "startPage" | "assetFolder", part: RemovalPart) => {
    const removable = part.state === "will-delete";
    return (
      <li key={key} className={s.removeRow}>
        <label>
          <input type="checkbox" checked={selection[key]} disabled={!removable || removing} onChange={(e) => setSelection((p) => ({ ...p, [key]: e.target.checked }))} />{" "}
          <strong>{part.label}</strong>
        </label>
        <p className={s.demoNote}>
          {part.state === "protected" ? "Won't be removed. " : part.state === "missing" ? "Nothing to remove. " : ""}
          {part.detail}
        </p>
        {part.pages && part.pages.length > 0 && (
          <div className={s.removePages}>
            <p className={s.demoNote}>A sample of the pages that will be removed. Open them in the CMS to check these are the right ones:</p>
            <ul className={s.removeReasonsPlain}>
              {part.pages.map((page, index) => (
                <li key={page.key}>
                  {index === 0 ? "Start page: " : ""}
                  {page.url ? (
                    <a href={page.url} target="_blank" rel="noopener noreferrer">
                      {page.name ?? "Open in the CMS"}
                    </a>
                  ) : (
                    (page.name ?? "Name not available")
                  )}
                  {page.type ? ` (${page.type})` : ""}
                </li>
              ))}
            </ul>
            {part.pagesMore ? (
              <p className={s.demoNote}>…and {part.pagesMore} more directly under the start page, plus everything below them.</p>
            ) : (
              <p className={s.demoNote}>Plus everything below them.</p>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <>
      <button type="button" className={`${s.button} ${s.dangerButton} ${s.linkButton}`} onClick={open}>
        Remove…
      </button>
      <dialog ref={dialog} className={s.envDialog} aria-labelledby={`${uid}-title`} onClose={reset}>
        <div className={s.envDialogHead}>
          <h2 id={`${uid}-title`}>Remove {name}</h2>
          <button type="button" className={`${s.button} ${s.linkButton}`} onClick={() => dialog.current?.close()} disabled={removing}>
            Close
          </button>
        </div>

        {result ? (
          <div className={s.removeBody}>
            <p role="status">
              <strong>{result.message}</strong>
            </p>
            {result.problems && (
              <ul className={s.removeSteps}>
                {result.problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            )}
            {result.steps.length > 0 && (
              <ul className={s.removeSteps}>
                {result.steps.map((step) => (
                  <li key={step.label}>
                    <strong>{OUTCOME[step.outcome]}</strong> · {step.label}
                    {step.note && <span className={s.demoNote}> {step.note}</span>}
                  </li>
                ))}
              </ul>
            )}
            <div className={s.demoLinks}>
              {result.localRemoved ? (
                <Link href="/" className={`${s.button} ${s.buttonPrimary} ${s.linkButton}`}>
                  Back to all demos
                </Link>
              ) : (
                <button type="button" className={`${s.button} ${s.linkButton}`} onClick={() => dialog.current?.close()}>
                  Close
                </button>
              )}
            </div>
          </div>
        ) : loading || !plan ? (
          <p className={s.muted}>Checking what can be removed…</p>
        ) : plan.state !== "ok" ? (
          <p>{plan.state === "forbidden" ? "This can only be done from the computer the manager is running on." : "That demo wasn't found. Refresh the page."}</p>
        ) : (
          <form
            className={s.removeBody}
            onSubmit={(event) => {
              event.preventDefault();
              if (anything && confirmed && !removing) remove();
            }}
          >
            <fieldset className={s.removeFieldset}>
              <legend>What to remove</legend>
              <ul className={s.removeList}>
                <li className={s.removeRow}>
                  <label>
                    <input
                      type="checkbox"
                      checked={selection.local}
                      disabled={plan.local.state !== "will-delete" || removing}
                      onChange={(e) => setSelection((p) => ({ ...p, local: e.target.checked }))}
                    />{" "}
                    <strong>Local folder and git branch</strong>
                  </label>
                  {plan.local.state === "will-delete" ? (
                    <p className={s.demoNote}>
                      <code>{plan.local.path}</code> and the branch <code>{branch}</code>.
                    </p>
                  ) : (
                    <ul className={s.removeReasons}>
                      {plan.local.reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  )}
                </li>
                {cmsRow("application", plan.application)}
                {cmsRow("startPage", plan.startPage)}
                {cmsRow("assetFolder", plan.assetFolder)}
              </ul>
            </fieldset>

            <p className={s.removeWarning} role="note">
              Things removed from the CMS are deleted permanently. They can&apos;t be restored from the CMS trash.
              {plan.prefix ? ` Content types starting with “${plan.prefix}” are not removed.` : " Content types are not removed."}
              {plan.exportUrl && (
                <>
                  {" "}
                  Want a copy first?{" "}
                  <a href={plan.exportUrl} target="_blank" rel="noopener noreferrer">
                    Open Export Data in the CMS
                  </a>
                  .
                </>
              )}
            </p>

            <div className={s.field}>
              <label htmlFor={`${uid}-confirm`} className={s.fieldLabel}>
                Type <code>{branch}</code> to confirm
              </label>
              <input
                id={`${uid}-confirm`}
                className={s.input}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                disabled={removing}
              />
            </div>

            <div className={s.formActions}>
              <button type="submit" className={`${s.button} ${s.dangerButton} ${s.dangerButtonFilled}`} disabled={!anything || !confirmed || removing}>
                {removing ? "Removing…" : "Remove what's ticked"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}
