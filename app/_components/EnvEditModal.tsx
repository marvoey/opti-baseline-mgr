"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateDemoEnvAction } from "../actions";
import { checkDemoEnvValue } from "@/lib/demo-env-fields";
import type { EditableSetting, EnvEditResult } from "@/lib/demo-env";
import s from "../home.module.css";

/**
 * A button that opens a form with every setting in the demo's .env. Secret values are never sent to the
 * page: their boxes start empty, and an empty box means "keep what's there". Only the boxes that were
 * changed are sent, and the server checks them again.
 */
export default function EnvEditModal({ branch, settings, title }: { branch: string; settings: EditableSetting[]; title: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const uid = useId();
  const [pending, startTransition] = useTransition();
  const [edits, setEdits] = useState<Record<string, string>>({}); // only the boxes that were typed in
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<EnvEditResult | null>(null);
  const [reveal, setReveal] = useState(false);

  // What would be sent: a changed box, or a filled-in secret box. A blank secret box means "keep".
  const changes: Record<string, string> = {};
  for (const { key, value, secret } of settings) {
    const typed = edits[key];
    if (typed === undefined) continue;
    if (secret ? typed.trim() !== "" : typed !== value) changes[key] = typed;
  }
  const clientErrors: Record<string, string> = {};
  for (const [key, typed] of Object.entries(changes)) {
    const checked = checkDemoEnvValue(key, typed);
    if ("error" in checked) clientErrors[key] = checked.error;
  }
  const count = Object.keys(changes).length;
  const valid = Object.keys(clientErrors).length === 0;

  const reset = () => {
    setEdits({});
    setServerErrors({});
    setResult(null);
    setReveal(false);
  };

  const save = () =>
    startTransition(async () => {
      const response = await updateDemoEnvAction(branch, changes);
      setResult(response);
      setServerErrors(response.errors ?? {});
      if (response.ok) {
        setEdits({}); // secrets typed in are gone from the page as soon as they are saved
        router.refresh(); // so the card and the view show the new state
      }
    });

  return (
    <>
      <button type="button" className={`${s.button} ${s.linkButton}`} onClick={() => dialog.current?.showModal()}>
        Edit
      </button>
      <dialog
        ref={dialog}
        className={s.envDialog}
        aria-labelledby={`${uid}-title`}
        onClose={reset}
        onClick={(event) => event.target === event.currentTarget && dialog.current?.close()}
      >
        <div className={s.envDialogHead}>
          <h2 id={`${uid}-title`}>{title}</h2>
          <button type="button" className={`${s.button} ${s.linkButton}`} onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>

        <p className={s.demoNote}>
          Values are saved exactly as typed, so put quotes around one that has spaces. Secret values are never shown: leave a box empty to keep
          what&apos;s there.
        </p>

        <form
          className={s.envEditForm}
          autoComplete="off"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (count > 0 && valid && !pending) save();
          }}
        >
          <div className={s.envEditFields}>
            {settings.map(({ key, value, secret, hasValue }) => {
              const inputId = `${uid}-${key}`;
              const error = serverErrors[key] || (edits[key] !== undefined ? clientErrors[key] : undefined);
              return (
                <div key={key} className={s.field}>
                  <label htmlFor={inputId} className={`${s.fieldLabel} ${s.envKey}`}>
                    {key}
                  </label>
                  <input
                    id={inputId}
                    name={key}
                    type={secret && !reveal ? "password" : "text"}
                    className={`${s.input} ${error ? s.inputError : ""}`}
                    value={edits[key] ?? (secret ? "" : value)}
                    placeholder={secret ? (hasValue ? "Set. Type a new value to replace it." : "Not set") : ""}
                    autoComplete="off"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `${inputId}-error` : undefined}
                    onChange={(e) => {
                      setEdits((previous) => ({ ...previous, [key]: e.target.value }));
                      setServerErrors((previous) => ({ ...previous, [key]: "" }));
                      setResult(null);
                    }}
                  />
                  {error && (
                    <p id={`${inputId}-error`} className={s.fieldError} role="alert">
                      {error}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <label className={s.reveal}>
            <input type="checkbox" checked={reveal} onChange={(e) => setReveal(e.target.checked)} /> Show the secret values I type
          </label>

          <div className={s.formActions}>
            <button type="submit" className={`${s.button} ${s.buttonPrimary}`} disabled={pending || count === 0 || !valid}>
              {pending ? "Saving…" : count > 1 ? `Save ${count} changes` : "Save changes"}
            </button>
            {result && !result.errors && (
              <p className={s.cloneNote} role={result.ok ? "status" : "alert"}>
                {result.message}
              </p>
            )}
          </div>
        </form>
      </dialog>
    </>
  );
}
