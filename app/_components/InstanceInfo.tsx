import path from "node:path";
import { isLocalRequest } from "@/lib/local-request";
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
    </div>
  );
}
