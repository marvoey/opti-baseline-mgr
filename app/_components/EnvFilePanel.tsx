import { getEnvStatus, readEnvPublicValues, type CheckState } from "@/lib/base-repo";
import s from "../home.module.css";
import EnvEditForm from "./EnvEditForm";
import EnvForm from "./EnvForm";
import SetupSteps from "./SetupSteps";

const STATE_TEXT: Record<CheckState, string> = { pass: "Passed", warn: "Check this", fail: "Needs attention" };
const MARKS: Record<CheckState, React.ReactNode> = {
  pass: <path d="m6 12.5 4 4 8-9" />,
  warn: <path d="M12 7v6M12 17h.01" />,
  fail: <path d="m7 7 10 10M17 7 7 17" />,
};

/** Step 2 of the app: the .env settings file, made from the base code's template. Shown once the base code is ready. */
export default async function EnvFilePanel() {
  const status = await getEnvStatus();

  const rows = (
    <ul className={s.checks}>
      {status.checks.map((check) => (
        <li key={check.id} className={s.checkRow}>
          <span className={`${s.mark} ${s[`mark_${check.state}`]}`}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {MARKS[check.state]}
            </svg>
            <span className={s.srOnly}>{STATE_TEXT[check.state]}: </span>
          </span>
          <div>
            <b>{check.label}</b>
            <p>{check.detail}</p>
          </div>
        </li>
      ))}
    </ul>
  );

  if (status.ok) {
    return (
      <>
      <details className={`${s.status} ${s.statusOk}`}>
        <summary className={s.statusSummary}>
          <span className={`${s.mark} ${s.mark_pass}`}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {MARKS.pass}
            </svg>
          </span>
          <span>
            <b>{status.headline}</b>
            <span className={s.statusPathInline}>
              <code>{status.path}</code>
            </span>
          </span>
          <span className={s.statusToggle}>Details and edit</span>
        </summary>
        {rows}
        {status.editable && (
          <div className={s.editBlock}>
            <h3 className={s.editTitle}>Edit values</h3>
            <p className={s.editNote}>
              Change a value by typing a new one. The two secrets are never shown here: leave a box empty to keep its value. Only
              the boxes you fill in are saved, and every other line in the file stays as it is.
            </p>
            <EnvEditForm initial={await readEnvPublicValues()} />
          </div>
        )}
      </details>
      <SetupSteps />
      </>
    );
  }

  return (
    <section className={s.status} aria-labelledby="env-status">
      <div className={s.statusHead}>
        <div>
          <div className={s.eyebrow}>Step 2 · Settings file</div>
          <h2 id="env-status" className={s.statusTitle}>
            {status.headline}
          </h2>
          <p className={s.statusPath}>
            {status.canFill
              ? "The file is there, but some values are still empty. Paste them below. Anything that's already set stays exactly as it is."
              : "It holds the passwords that connect your demos to Optimizely CMS, so it stays private on this computer. Paste the four values below and the manager creates it for you. The port and the CMS content IDs are already filled in."}
          </p>
        </div>
      </div>

      {(status.canCreate || status.canFill) && <EnvForm keys={status.missing} mode={status.canCreate ? "create" : "fill"} />}

      {rows}

      {(status.canCreate || status.canFill) && (
        <p className={s.statusFoot}>
          This replaces {status.canCreate ? "copying .env.example to .env and " : ""}pasting each value into the file by hand. Once
          it&apos;s saved, give your new API key full access on Root in the CMS (Settings → Set Access Rights), or later steps will
          fail with a 403 error.
        </p>
      )}
    </section>
  );
}
