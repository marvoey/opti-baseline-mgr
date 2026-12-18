import Image from "next/image";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import s from "../home.module.css";
import InstanceInfo from "./InstanceInfo";

/** The header, page frame and footer shared by every page. */
export default function SiteShell({ current, children }: { current: "demos" | "setup" | "how"; children: ReactNode }) {
  return (
    <div className={s.page}>
      <header className={s.topbar}>
        <div className={s.topbarIn}>
          <Image className={s.logo} src="/optimizely-logo.svg" alt="Optimizely" width={128} height={44} priority />
          <span className={s.spacer} />
          <nav className={s.nav} aria-label="Main">
            <Link href="/" aria-current={current === "demos" ? "page" : undefined}>
              Demos
            </Link>
            <Link href="/setup" aria-current={current === "setup" ? "page" : undefined}>
              Setup
            </Link>
            <Link href="/how-it-works" aria-current={current === "how" ? "page" : undefined}>
              How it works
            </Link>
          </nav>
        </div>
      </header>
      <Suspense fallback={null}>
        <InstanceInfo />
      </Suspense>

      <main className={s.wrap}>{children}</main>

      <footer className={s.foot}>Optimizely · Demo Manager</footer>
    </div>
  );
}
