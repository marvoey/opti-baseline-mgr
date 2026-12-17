import { connection } from "next/server";
import { PLATFORM, PLATFORM_LABEL } from "@/lib/platform";
import s from "../home.module.css";

/** Which setup the manager is running in. Sites and jobs started from a different setup can't be seen or stopped from here. */
export default async function DetectedSetup() {
  await connection(); // read at request time, not baked in at build time
  return (
    <p className={s.detectedSetup}>
      Running on: <b>{PLATFORM_LABEL[PLATFORM]}</b>
    </p>
  );
}
