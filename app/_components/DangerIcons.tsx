/** Warning pictures for the "Remove this demo" card. Decorative: the words next to them say the same thing. */
type IconProps = { size?: number };

const base = (size: number) => ({ width: size, height: size, viewBox: "0 0 24 24", "aria-hidden": true as const, focusable: false as const });

/** A warning triangle with an exclamation mark. */
export function WarningTriangle({ size = 24 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M12 2.5 22.5 20.5H1.5L12 2.5Z" fill="#facc15" stroke="#111" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M12 9v5.5" stroke="#111" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="12" cy="17.4" r="1.25" fill="#111" />
    </svg>
  );
}

/** A red stop sign. */
export function StopSign({ size = 24 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M8.2 2h7.6L22 8.2v7.6L15.8 22H8.2L2 15.8V8.2L8.2 2Z" fill="#b42318" stroke="#fff" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M7 12h10" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

/** A trash can. */
export function TrashCan({ size = 24 }: IconProps) {
  return (
    <svg {...base(size)} fill="none" stroke="#b42318" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 6.5h17M9.5 6.5V4h5v2.5M6 6.5l1 14h10l1-14M10 10.5v6M14 10.5v6" />
    </svg>
  );
}

/** A skull and crossbones, drawn simply. */
export function Skull({ size = 24 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M4 20 20 15M20 20 4 15" stroke="#111" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M12 2.5c-4.4 0-7.5 3-7.5 6.9 0 2.4 1.1 4 2.6 5v2.1h9.8v-2.1c1.5-1 2.6-2.6 2.6-5 0-3.9-3.1-6.9-7.5-6.9Z" fill="#fff" stroke="#111" strokeWidth="1.8" strokeLinejoin="round" />
      <circle cx="9" cy="10" r="1.9" fill="#111" />
      <circle cx="15" cy="10" r="1.9" fill="#111" />
      <path d="M12 12.3 11 14.4h2L12 12.3ZM10.2 16.8v1.6M12 16.8v1.6M13.8 16.8v1.6" stroke="#111" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}
