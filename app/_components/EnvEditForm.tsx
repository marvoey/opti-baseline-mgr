"use client";

import { useActionState, useId, useState } from "react";
import { updateEnvValuesAction } from "../actions";
import { ENV_FIELDS, checkEnvValue, cleanPasted, type EnvErrors, type EnvFieldKey } from "@/lib/env-fields";
import type { EnvFormResult } from "@/lib/base-repo";
import s from "../home.module.css";

type Values = Record<EnvFieldKey, string>;

/**
 * Change values that are already in .env. The address and Client ID show their current value. The two
 * secrets are never sent to the page: leave their boxes empty to keep them, paste a new one to replace it.
 */
export default function EnvEditForm({ initial }: { initial: Partial<Record<EnvFieldKey, string>> }) {
  const blank: Values = {
    OPTIMIZELY_CMS_URL: initial.OPTIMIZELY_CMS_URL ?? "",
    OPTIMIZELY_GRAPH_SINGLE_KEY: "",
    OPTIMIZELY_CMS_CLIENT_ID: initial.OPTIMIZELY_CMS_CLIENT_ID ?? "",
    OPTIMIZELY_CMS_CLIENT_SECRET: "",
  };
  const [values, setValues] = useState<Values>(blank);
  const [touched, setTouched] = useState<Partial<Record<EnvFieldKey, boolean>>>({});
  const [reveal, setReveal] = useState(false);
  const [result, formAction, pending] = useActionState<EnvFormResult | null, FormData>(updateEnvValuesAction, null);
  const uid = useId();

  // Errors from the server stay until that box is edited. After a successful save, the secret boxes empty again.
  const [seen, setSeen] = useState<{ source: EnvFormResult | null; errors: EnvErrors }>({ source: null, errors: {} });
  if (result !== seen.source) {
    setSeen({ source: result, errors: result?.errors ?? {} });
    if (result?.ok) {
      setValues((v) => ({ ...v, OPTIMIZELY_GRAPH_SINGLE_KEY: "", OPTIMIZELY_CMS_CLIENT_SECRET: "" }));
      setTouched({});
    }
  }

  const errorFor = (key: EnvFieldKey): string | undefined => {
    if (seen.errors[key]) return seen.errors[key];
    if (!touched[key] || cleanPasted(values[key]) === "") return undefined;
    const checked = checkEnvValue(key, values[key]);
    return "error" in checked ? checked.error : undefined;
  };

  // Something to save: at least one box differs from what's there, and every filled box is valid.
  const filled = ENV_FIELDS.filter(({ key }) => cleanPasted(values[key]) !== "");
  const changed = filled.some(({ key }) => cleanPasted(values[key]) !== (initial[key] ?? ""));
  const valid = filled.every(({ key }) => "value" in checkEnvValue(key, values[key]));

  return (
    <form action={formAction} className={s.envForm} autoComplete="off" noValidate>
      {ENV_FIELDS.map(({ key, label, secret, placeholder }) => {
        const error = errorFor(key);
        const inputId = `${uid}-${key}`;
        return (
          <div key={key} className={s.field}>
            <label htmlFor={inputId} className={s.fieldLabel}>
              {label}
            </label>
            <input
              id={inputId}
              name={key}
              type={secret && !reveal ? "password" : "text"}
              className={`${s.input} ${error ? s.inputError : ""}`}
              value={values[key]}
              placeholder={secret ? "Set. Paste a new one to replace it." : placeholder}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${inputId}-error` : undefined}
              onChange={(e) => {
                setValues((v) => ({ ...v, [key]: e.target.value }));
                setSeen((prev) => ({ ...prev, errors: { ...prev.errors, [key]: undefined } }));
              }}
              onBlur={() => {
                setValues((v) => ({ ...v, [key]: cleanPasted(v[key]) }));
                setTouched((t) => ({ ...t, [key]: true }));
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

      <label className={s.reveal}>
        <input type="checkbox" checked={reveal} onChange={(e) => setReveal(e.target.checked)} /> Show the values in these boxes
      </label>

      <div className={s.formActions}>
        <button type="submit" className={`${s.button} ${s.buttonPrimary}`} disabled={pending || !changed || !valid}>
          {pending ? "Saving…" : "Save changes"}
        </button>
        {result && !result.errors && (
          <p className={s.cloneNote} role={result.ok ? "status" : "alert"}>
            {result.message}
          </p>
        )}
      </div>
    </form>
  );
}
