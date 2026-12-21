import type { ReactNode } from "react";
import s from "../home.module.css";

/** Round icon-only buttons for a demo's actions. The label is the hover tooltip and what screen readers announce. */
type Common = { label: string; icon: ReactNode; primary?: boolean };

const cls = (primary?: boolean) => `${s.button} ${s.iconButton}${primary ? ` ${s.buttonPrimary}` : ""}`;

export function IconButton({ label, icon, primary, onClick, disabled }: Common & { onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className={cls(primary)} title={label} aria-label={label} disabled={disabled} onClick={onClick}>
      {icon}
    </button>
  );
}

export function IconLink({ label, icon, primary, href, external = true }: Common & { href: string; external?: boolean }) {
  return (
    <a className={cls(primary)} title={label} aria-label={label} href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
      {icon}
    </a>
  );
}

const svg = (children: ReactNode, fill = false) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {children}
  </svg>
);

export const PlayIcon = () => svg(<path d="M7 4.5v15l12-7.5-12-7.5Z" />, true);
export const StopIcon = () => svg(<rect x="6" y="6" width="12" height="12" rx="2" />, true);
export const CancelIcon = () => svg(<path d="m6 6 12 12M18 6 6 18" />);
export const OpenSiteIcon = () => svg(<path d="M14 4h6v6M20 4 10 14M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />);
export const CodeIcon = () => svg(<path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14" />);
export const CmsIcon = () =>
  svg(
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 9h18M8 14h8" />
    </>,
  );
export const PackageMinusIcon = () =>
  svg(
    <>
      <path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5v-9Z" />
      <path d="m3 7.5 9 4.5 9-4.5M12 12v9" />
      <path d="M16.5 17.5h5" stroke="#b42318" />
    </>,
  );
