"use server";

import { revalidatePath } from "next/cache";
import { cloneBaseRepo, saveEnvValues, updateEnvValues, type CloneResult, type EnvFormResult } from "@/lib/base-repo";
import { ENV_FIELDS } from "@/lib/env-fields";
import { isJobKind, startJob, stopJob } from "@/lib/jobs";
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

  revalidatePath("/", "layout");
  return result;
}

/**
 * Saves the pasted values into .env (creating it from the template if needed). The only input is the form;
 * the location is fixed on the server, and so is which values are needed. The values are secrets: they are never logged and never sent back.
 */
export async function saveEnvValuesAction(_previous: EnvFormResult | null, formData: FormData): Promise<EnvFormResult> {
  if (!(await isLocalRequest())) {
    return { ok: false, message: "This can only be done from the computer the manager is running on." };
  }

  // Take only the fields we expect, so extra form entries can't reach the file.
  const raw: Record<string, unknown> = {};
  for (const { key } of ENV_FIELDS) raw[key] = formData.get(key);

  console.info("[base-repo] .env save requested");
  const result = await saveEnvValues(raw);
  console.info(`[base-repo] .env save ${result.ok ? "finished" : "failed"}`);

  revalidatePath("/", "layout");
  return result;
}

/**
 * Replaces values that are already in .env. Blank boxes are left alone. Same rules as saving: the only
 * input is the form, the location is fixed, and secrets are never logged or sent back.
 */
export async function updateEnvValuesAction(_previous: EnvFormResult | null, formData: FormData): Promise<EnvFormResult> {
  if (!(await isLocalRequest())) {
    return { ok: false, message: "This can only be done from the computer the manager is running on." };
  }

  const raw: Record<string, unknown> = {};
  for (const { key } of ENV_FIELDS) raw[key] = formData.get(key);

  console.info("[base-repo] .env update requested");
  const result = await updateEnvValues(raw);
  console.info(`[base-repo] .env update ${result.ok ? "finished" : "failed"}`);

  revalidatePath("/", "layout");
  return result;
}

/** Starts one of the fixed setup commands. The only input is its name, checked against the allowed list. */
export async function startJobAction(kind: string): Promise<{ ok: boolean; message: string }> {
  if (!(await isLocalRequest())) return { ok: false, message: "This can only be done from the computer the manager is running on." };
  if (!isJobKind(kind)) return { ok: false, message: "Unknown step." };
  return startJob(kind);
}

export async function stopJobAction(kind: string): Promise<{ ok: boolean; message: string }> {
  if (!(await isLocalRequest())) return { ok: false, message: "This can only be done from the computer the manager is running on." };
  if (!isJobKind(kind)) return { ok: false, message: "Unknown step." };
  return stopJob(kind);
}
