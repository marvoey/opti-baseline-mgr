import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { getBaseRepoStatus, getEnvStatus, getInstallStatus } from "@/lib/base-repo";
import { snapshots } from "@/lib/jobs";
import { BaseRepoChecking } from "../../_components/BaseRepoStatus";
import CreateDemo from "../../_components/CreateDemo";
import SiteShell from "../../_components/SiteShell";
import s from "../../home.module.css";

export const metadata: Metadata = {
  title: "Create a demo · Demo Manager",
  description: "Create a new demo site: its CMS pieces, its git branch and folder, and its settings file.",
};

async function CreateContent() {
  await connection(); // depends on the disk and on what has run, so never decided at build time
  const [base, env, install] = await Promise.all([getBaseRepoStatus(), getEnvStatus(), getInstallStatus()]);
  const connected = snapshots().align?.summary === "passed";

  if (base.ok && env.ok && install.installed && connected) return <CreateDemo />;

  return (
    <section className={s.status}>
      <div className={s.eyebrow}>New demo</div>
      <h1 className={s.statusTitle}>Finish setting up first</h1>
      <p className={s.statusPath}>
        A demo is created from the base code and your CMS, so both need to be ready. Open the home page, which checks everything
        and tells you what&apos;s left.
      </p>
      <div className={s.actions}>
        <Link href="/" className={`${s.button} ${s.buttonPrimary} ${s.linkButton}`}>
          Go to the home page
        </Link>
      </div>
    </section>
  );
}

export default function NewDemo() {
  return (
    <SiteShell current="demos">
      <Suspense fallback={<BaseRepoChecking />}>
        <CreateContent />
      </Suspense>
    </SiteShell>
  );
}
