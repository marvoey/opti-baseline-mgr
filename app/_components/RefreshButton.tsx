"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import s from "../home.module.css";
import { pollNow } from "./DemoLive";

export default function RefreshButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button type="button" className={s.button} disabled={pending} onClick={() => startTransition(() => { router.refresh(); void pollNow(); })}>
      {pending ? "Refreshing…" : "Refresh"}
    </button>
  );
}
