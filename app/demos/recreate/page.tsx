import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { getBaseRepoStatus, getEnvStatus, getInstallStatus } from "@/lib/base-repo";
import { listRecreatableBranches } from "@/lib/demo-recreate";
import { pickedEnvInfo, pickedEnvPath } from "@/lib/env-picker";
import { BaseRepoChecking } from "../../_components/BaseRepoStatus";
import RecreateDemo from "../../_components/RecreateDemo";
import SiteShell from "../../_components/SiteShell";
import s from "../../home.module.css";

export const metadata: Metadata = {
  title: "Recreate a demo",
  description: "Bring back the folder of a demo whose branch already exists, with its settings file.",
};

function Message({ title, text }: { title: string; text: string }) {
  return (
    <section className={s.status}>
      <div className={s.eyebrow}>Recreate a demo</div>
      <h1 className={s.statusTitle}>{title}</h1>
      <p className={s.statusPath}>{text}</p>
      <div className={s.actions}>
        <Link href="/" className={`${s.button} ${s.buttonPrimary} ${s.linkButton}`}>
          Go to the home page
        </Link>
      </div>
    </section>
  );
}

async function RecreateContent() {
  await connection(); // depends on the disk and on git, so never decided at build time
  const [base, env, install] = await Promise.all([getBaseRepoStatus(), getEnvStatus(), getInstallStatus()]);
  if (!(base.ok && env.ok && install.installed)) {
    return <Message title="Finish setting up first" text="A demo folder is made from the base code, so it needs to be ready. Open the home page, which checks everything and tells you what's left." />;
  }

  const branches = await listRecreatableBranches();
  if (branches.length === 0) {
    return <Message title="No branches to recreate" text="Every branch of the base code that this computer knows about already has a demo folder. Branches that were only just added on GitHub show up after the base code fetches them." />;
  }
  return <RecreateDemo branches={branches} initialEnvPath={pickedEnvPath()} initialInfo={await pickedEnvInfo()} />;
}

export default function Recreate() {
  return (
    <SiteShell current="demos">
      <Suspense fallback={<BaseRepoChecking />}>
        <RecreateContent />
      </Suspense>
    </SiteShell>
  );
}
