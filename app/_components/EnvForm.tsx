"use client";

import { useActionState, useId, useState } from "react";
import { saveEnvValuesAction } from "../actions";
import { ENV_FIELDS, checkEnvValue, cleanPasted, type EnvErrors, type EnvFieldKey } from "@/lib/env-fields";
import type { EnvFormResult } from "@/lib/base-repo";
import s from "../home.module.css";

const SETUP_GUIDE_STEP_10 = "https://setup-guide.optimoey.com/setup-guide#s10";

type Values = Record<EnvFieldKey, string>;
const EMPTY: Values = {
  OPTIMIZELY_CMS_URL: "",
  OPTIMIZELY_GRAPH_SINGLE_KEY: "",
  OPTIMIZELY_CMS_CLIENT_ID: "",
  OPTIMIZELY_CMS_CLIENT_SECRET: "",
};

/**
 * Paste the four CMS values, press one button, and the .env file is created with them in place.
 * The browser checks as you go for quick feedback; the server checks again before anything is written.
 */
export default function EnvForm({ keys, mode }: { keys: EnvFieldKey[]; mode: "create" | "fill" }) {
  const fields = ENV_FIELDS.filter((f) => keys.includes(f.key));
  const [values, setValues] = useState<Values>(EMPTY);
  const [touched, setTouched] = useState<Partial<Record<EnvFieldKey, boolean>>>({});
  const [reveal, setReveal] = useState(false);
  const [result, formAction, pending] = useActionState<EnvFormResult | null, FormData>(saveEnvValuesAction, null);
  const uid = useId();

  // Errors from the server count too, until the person edits that box.
  const [serverErrors, setServerErrors] = useState<{ source: EnvFormResult | null; errors: EnvErrors }>({ source: null, errors: {} });
  if (result !== serverErrors.source) setServerErrors({ source: result, errors: result?.errors ?? {} });

  const errorFor = (key: EnvFieldKey): string | undefined => {
    if (serverErrors.errors[key]) return serverErrors.errors[key];
    if (!touched[key]) return undefined;
    const checked = checkEnvValue(key, values[key]);
    return "error" in checked ? checked.error : undefined;
  };

  const allGood = fields.every(({ key }) => "value" in checkEnvValue(key, values[key]));

  return (
    <form action={formAction} className={s.envForm} autoComplete="off" noValidate>
      {fields.map(({ key, label, secret, placeholder, where }, index) => {
        const error = errorFor(key);
        const inputId = `${uid}-${key}`;
        return (
          <div key={key} className={s.field}>
            <label htmlFor={inputId} className={s.fieldLabel}>
              <span className={s.fieldNum}>{index + 1}</span>
              {label}
            </label>
            <input
              id={inputId}
              name={key}
              type={secret && !reveal ? "password" : "text"}
              className={`${s.input} ${error ? s.inputError : ""}`}
              value={values[key]}
              placeholder={placeholder}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              aria-describedby={`${inputId}-where ${error ? `${inputId}-error` : ""}`.trim()}
              onChange={(e) => {
                setValues((v) => ({ ...v, [key]: e.target.value }));
                setServerErrors((prev) => ({ ...prev, errors: { ...prev.errors, [key]: undefined } }));
              }}
              // Tidy what was pasted (spaces, line breaks, quote marks) as soon as the box loses focus.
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
            <p id={`${inputId}-where`} className={s.fieldWhere}>
              {where}
            </p>
          </div>
        );
      })}

      <label className={s.reveal}>
        <input type="checkbox" checked={reveal} onChange={(e) => setReveal(e.target.checked)} /> Show the pasted values
      </label>

      <div className={s.formActions}>
        <button type="submit" className={`${s.button} ${s.buttonPrimary}`} disabled={pending || !allGood}>
          {pending ? "Saving…" : mode === "create" ? "Create the .env file" : "Save these values"}
        </button>
        <a href={SETUP_GUIDE_STEP_10} target="_blank" rel="noopener noreferrer">
          Need help finding these? Setup guide, Step 10
        </a>
      </div>

      {result && !result.ok && !result.errors && (
        <p className={s.cloneNote} role="alert">
          {result.message}
        </p>
      )}
    </form>
  );
}
