import type { Metadata } from "next";
import { Suspense } from "react";
import BaseRepoStatus, { BaseRepoChecking } from "../_components/BaseRepoStatus";
import DetectedSetup from "../_components/DetectedSetup";
import SiteShell from "../_components/SiteShell";

export const metadata: Metadata = {
  title: "Setup · Demo Manager",
  description: "Check that the base code, settings file, packages and CMS connection are all in place.",
};

/** Every setup step, always available: for first-time setup and for troubleshooting. */
export default function Setup() {
  return (
    <SiteShell current="setup">
      <Suspense fallback={null}>
        <DetectedSetup />
      </Suspense>
      <Suspense fallback={<BaseRepoChecking />}>
        <BaseRepoStatus />
      </Suspense>
    </SiteShell>
  );
}
