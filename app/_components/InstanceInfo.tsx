import path from "node:path";
import { isLocalRequest } from "@/lib/local-request";
import { vscodeLink } from "@/lib/vscode-link";
import s from "../home.module.css";

/**
 * Shows the instance (the folder this app sits in) and where it is on disk.
 * The path is only shown to requests from this computer, so it isn't exposed over the network.
 */
export default async function InstanceInfo() {
  if (!(await isLocalRequest())) return null;
  const location = path.resolve(process.cwd(), "..");
  const name = path.basename(location) || location;
  return (
    <div className={s.instance}>
      <span>
        Instance: <strong>{name}</strong>
      </span>
      <span>
        Location: <code>{location}</code>
      </span>
      <a href={vscodeLink(process.cwd())}>Open this manager&apos;s code in VS Code</a>
    </div>
  );
}
