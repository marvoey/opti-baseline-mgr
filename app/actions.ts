"use server";

import { revalidatePath } from "next/cache";
import { cloneBaseRepo, type CloneResult } from "@/lib/base-repo";
import { isLocalRequest } from "@/lib/local-request";

/**
 * Clones the base code into place. Takes no arguments on purpose: the repository address and
 * the destination are fixed on the server, so a request can't choose either.
 */
export async function cloneBaseRepoAction(): Promise<CloneResult> {
  if (!(await isLocalRequest())) {
    return { ok: false, message: "This can only be done from the computer the manager is running on." };
  }

  console.info("[base-repo] clone requested");
  const result = await cloneBaseRepo();
  console.info(`[base-repo] clone ${result.ok ? "finished" : "failed"}`);

  revalidatePath("/");
  return result;
}
