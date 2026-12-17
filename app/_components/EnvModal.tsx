"use client";

import { useRef } from "react";
import s from "../home.module.css";

/**
 * A button that opens the whole .env file in a dialog. `text` arrives already hidden on the server
 * (secret values are dots), so nothing secret is ever in the page. The browser's own <dialog> gives
 * the focus trap, the Escape key and the dimmed backdrop.
 */
export default function EnvModal({ text, title }: { text: string; title: string }) {
  const dialog = useRef<HTMLDialogElement>(null);

  return (
    <>
      <button type="button" className={`${s.button} ${s.linkButton}`} onClick={() => dialog.current?.showModal()}>
        View .env
      </button>
      <dialog
        ref={dialog}
        className={s.envDialog}
        aria-labelledby="env-dialog-title"
        // A click on the dimmed area (the dialog element itself, not its contents) closes it.
        onClick={(event) => event.target === event.currentTarget && dialog.current?.close()}
      >
        <div className={s.envDialogHead}>
          <h2 id="env-dialog-title">{title}</h2>
          <button type="button" className={`${s.button} ${s.linkButton}`} onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
        <pre className={`${s.envPre} ${s.envPreModal}`} tabIndex={0}>
          {text}
        </pre>
      </dialog>
    </>
  );
}
