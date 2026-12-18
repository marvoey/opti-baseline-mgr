"use client";

import s from "../home.module.css";
import { setPolling, usePollingPaused } from "./DemoLive";

/** Pauses or resumes the live status checks of the demos. Start and Stop still update the page. */
export default function PauseButton() {
  const paused = usePollingPaused();
  return (
    <button type="button" className={s.button} aria-pressed={paused} onClick={() => setPolling(paused)} title={paused ? "Live updates are paused" : "Pause live updates"}>
      {paused ? "Resume updates" : "Pause updates"}
    </button>
  );
}
