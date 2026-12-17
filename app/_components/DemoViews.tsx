"use client";

import type { Demo } from "@/lib/demos";
import DemoCard from "./DemoCard";
import DemoTable from "./DemoTable";
import { useView } from "./ViewToggle";
import s from "../home.module.css";

/** The demos as a list (the default) or as cards, following the switch in the banner. */
export default function DemoViews({ items, cmsUrl }: { items: { demo: Demo; vscodeHref: string }[]; cmsUrl: string | null }) {
  const view = useView();

  return (
    <>
      {view === "cards" ? (
        <ul className={s.demoGrid}>
          {items.map(({ demo, vscodeHref }) => (
            <DemoCard key={demo.path} demo={demo} cmsUrl={cmsUrl} vscodeHref={vscodeHref} />
          ))}
        </ul>
      ) : (
        <DemoTable demos={items.map(({ demo }) => demo)} />
      )}
    </>
  );
}
