import { connection } from "next/server";
import { BASE_REPO, getBaseRepoStatus, type CheckState } from "@/lib/base-repo";
import s from "../home.module.css";
import CloneButton from "./CloneButton";
import EnvFilePanel from "./EnvFilePanel";

const STATE_TEXT: Record<CheckState, string> = {
  pass: "Passed",
  warn: "Check this",
  fail: "Needs attention",
};

const MARKS: Record<CheckState, React.ReactNode> = {
  pass: <path d="m6 12.5 4 4 8-9" />,
  warn: <path d="M12 7v6M12 17h.01" />,
  fail: <path d="m7 7 10 10M17 7 7 17" />,
};

export function BaseRepoChecking() {
  return (
    <section className={s.status} aria-busy="true">
      <h2 className={s.statusTitle}>Checking your base code…</h2>
    </section>
  );
}

/** The first thing the manager does: is the base code cloned, in the right place, and the right repo? */
export default async function BaseRepoStatus() {
  await connection(); // read the disk on every request, never at build time
  const status = await getBaseRepoStatus();

  const checkList = (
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

  // Everything passed: a slim banner, with the details one click away.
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
          <span className={s.statusToggle}>Details</span>
        </summary>
        {checkList}
      </details>
      <EnvFilePanel />
      </>
    );
  }

  return (
    <section className={s.status} aria-labelledby="base-status">
      <div className={s.statusHead}>
        <div>
          <div className={s.eyebrow}>Step 1 · Base code check</div>
          <h2 id="base-status" className={s.statusTitle}>
            {status.headline}
          </h2>
          <p className={s.statusPath}>
            Expected at <code>{status.path}</code>
          </p>
        </div>
        {status.canClone && (
          <div className={s.statusAction}>
            <CloneButton />
          </div>
        )}
      </div>

      {checkList}

      {status.canClone && (
        <p className={s.statusFoot}>
          Cloning replaces this command: <code>git clone {BASE_REPO.cloneUrl} {BASE_REPO.folder}</code>
        </p>
      )}
    </section>
  );
}
