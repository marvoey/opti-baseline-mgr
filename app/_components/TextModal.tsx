"use client";

import { useId, useRef } from "react";
import s from "../home.module.css";

/**
 * A button that opens a block of text (a file, a definition) in a dialog. The text arrives ready to show,
 * with anything secret already hidden on the server, so nothing secret is ever in the page. The browser's
 * own <dialog> gives the focus trap, the Escape key and the dimmed backdrop.
 */
export default function TextModal({ text, title, label }: { text: string; title: string; label: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const uid = useId();

  return (
    <>
      <button type="button" className={`${s.button} ${s.linkButton}`} onClick={() => dialog.current?.showModal()}>
        {label}
      </button>
      <dialog
        ref={dialog}
        className={s.envDialog}
        aria-labelledby={`${uid}-title`}
        // A click on the dimmed area (the dialog element itself, not its contents) closes it.
        onClick={(event) => event.target === event.currentTarget && dialog.current?.close()}
      >
        <div className={s.envDialogHead}>
          <h2 id={`${uid}-title`}>{title}</h2>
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
