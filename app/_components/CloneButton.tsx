"use client";

import { useActionState } from "react";
import { cloneBaseRepoAction } from "../actions";
import type { CloneResult } from "@/lib/base-repo";
import s from "../home.module.css";

export default function CloneButton() {
  const [result, formAction, pending] = useActionState<CloneResult | null>(
    async () => cloneBaseRepoAction(),
    null,
  );

  return (
    <form action={formAction} className={s.cloneForm}>
      <button type="submit" className={`${s.button} ${s.buttonPrimary}`} disabled={pending}>
        {pending ? "Cloning…" : "Clone the base code"}
      </button>
      {pending && <p className={s.cloneNote}>This can take a minute. Keep this page open.</p>}
      {result && !result.ok && (
        <p className={s.cloneNote} role="alert">
          {result.message}
        </p>
      )}
    </form>
  );
}
