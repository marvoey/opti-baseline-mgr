import { Suspense } from "react";
import { connection } from "next/server";
import { getBaseRepoStatus, getEnvStatus, getInstallStatus } from "@/lib/base-repo";
import { snapshots } from "@/lib/jobs";
import BaseRepoStatus, { BaseRepoChecking } from "./_components/BaseRepoStatus";
import ConnectPanel from "./_components/ConnectPanel";
import Dashboard from "./_components/Dashboard";
import SiteShell from "./_components/SiteShell";

/**
 * Setting up: the setup steps. Set up: the demos.
 * "Set up" means the base code, the settings file and the packages all check out, and the CMS connection
 * has been confirmed (which the connection panel does by itself, then the page turns into the dashboard).
 */
async function HomeContent() {
  await connection(); // the answer depends on the disk and on what has run, so never decide it at build time
  const [base, env, install] = await Promise.all([getBaseRepoStatus(), getEnvStatus(), getInstallStatus()]);

  if (!(base.ok && env.ok && install.installed)) return <BaseRepoStatus />;
  if (snapshots().align?.summary === "passed") return <Dashboard />;
  return <ConnectPanel />;
}

export default function Home() {
  return (
    <SiteShell current="demos">
      <Suspense fallback={<BaseRepoChecking />}>
        <HomeContent />
      </Suspense>
    </SiteShell>
  );
}
