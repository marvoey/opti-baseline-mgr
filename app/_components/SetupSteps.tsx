import { getInstallStatus } from "@/lib/base-repo";
import ConnectPanel from "./ConnectPanel";
import InstallPanel from "./InstallPanel";

/** The steps after the settings file: install the packages, then check the CMS connection and start the website. */
export default async function SetupSteps() {
  const { installed } = await getInstallStatus();
  return (
    <>
      <InstallPanel installed={installed} />
      {installed && <ConnectPanel />}
    </>
  );
}
