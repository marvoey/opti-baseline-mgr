"use server";

import { revalidatePath } from "next/cache";
import { cloneBaseRepo, saveEnvValues, updateEnvValues, type CloneResult, type EnvFormResult } from "@/lib/base-repo";
import { ENV_FIELDS } from "@/lib/env-fields";
import { validateDemo, type DemoErrors } from "@/lib/demo-fields";
import { updateDemoEnvValues, type EnvEditResult } from "@/lib/demo-env";
import { buildRemovalPlan, removeDemo, type RemovalPlan, type RemovalResult } from "@/lib/demo-remove";
import { createRecreate, previewRecreate, type RecreateResult } from "@/lib/demo-recreate";
import { pickEnvFile, type EnvInfo } from "@/lib/env-picker";
import { getDemo } from "@/lib/demos";
import { startFreeDemoSpace, type FreeSpaceStart } from "@/lib/demo-free-space";
import { startDemoSite, stopDemoSite } from "@/lib/demo-sites";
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
  // The demo commands need values and have their own action below.
  if (!isJobKind(kind) || kind === "demo-dry" || kind === "demo-create" || kind === "recreate-install") return { ok: false, message: "Unknown step." };
  return startJob(kind);
}

/**
 * Previews or creates a demo. The input is the four form values, which are checked here again with the same
 * strict rules as the form; the server then only creates a demo that was just previewed with the same values.
 */
export async function startDemoAction(
  mode: "preview" | "create" | "resume",
  input: Record<string, unknown>,
): Promise<{ ok: boolean; message: string; errors?: DemoErrors }> {
  if (!(await isLocalRequest())) return { ok: false, message: "This can only be done from the computer the manager is running on." };
  if (mode !== "preview" && mode !== "create" && mode !== "resume") return { ok: false, message: "Unknown step." };

  // Take only the four expected fields, so nothing else in the request can reach the command.
  const checked = validateDemo({ name: input?.name, branch: input?.branch, prefix: input?.prefix, opp: input?.opp });
  if (!checked.ok) return { ok: false, message: "Check the highlighted boxes.", errors: checked.errors };

  const result = await startJob(mode === "preview" ? "demo-dry" : "demo-create", { demo: checked.value, resume: mode === "resume" });
  return result;
}

/**
 * Opens the computer's file dialog so the person can choose the .env file to copy the shared settings from. Takes no
 * arguments: the server remembers the chosen file, so no request can name a path of its own. Returns the full path (for
 * showing it) and what the file says about the site (name, prefix, folder: to fill the boxes in), never anything else from the file.
 */
export async function pickEnvFileAction(): Promise<{ ok: boolean; message: string; path?: string; info?: EnvInfo }> {
  if (!(await isLocalRequest())) return { ok: false, message: "This can only be done from the computer the manager is running on." };
  return pickEnvFile();
}

/**
 * Previews or recreates the folder of a demo whose branch already exists. The input is the branch and the site name, plus the prefix and opportunity folder when the file can't supply them; the .env to
 * copy from is the file chosen with pickEnvFileAction. Everything is checked again on the server (the branch must be one
 * git lists); only a preview of the same values and the same file content can be created. The file's contents are
 * secrets: never logged and never sent back. When the folder and .env are ready, the packages are installed in it as a job.
 */
export async function recreateDemoAction(mode: "preview" | "create", input: Record<string, unknown>): Promise<RecreateResult> {
  if (!(await isLocalRequest())) return { ok: false, message: "This can only be done from the computer the manager is running on." };
  if (mode !== "preview" && mode !== "create") return { ok: false, message: "Unknown step." };

  // Take only the expected fields, so nothing else in the request can reach git or the .env.
  const raw = { branch: input?.branch, name: input?.name, prefix: input?.prefix, opp: input?.opp };
  if (mode === "preview") return previewRecreate(raw);

  const result = await createRecreate(raw);
  if (!result.ok || !result.createdBranch) return result;
  revalidatePath("/", "layout");

  // The folder comes from git's own list, not from the request.
  const demo = await getDemo(result.createdBranch);
  if (!demo || demo.broken) return { ok: false, message: "The folder was created but couldn't be found again. Refresh the page." };
  const install = await startJob("recreate-install", { cwd: demo.path });
  return install.ok ? result : { ...result, message: `The folder and settings file are ready, but the packages weren't installed: ${install.message} Run yarn install in the folder.` };
}

export async function stopJobAction(kind: string): Promise<{ ok: boolean; message: string }> {
  if (!(await isLocalRequest())) return { ok: false, message: "This can only be done from the computer the manager is running on." };
  if (!isJobKind(kind)) return { ok: false, message: "Unknown step." };
  return stopJob(kind);
}

/** Starts a demo's website. The only input is the demo's branch; its folder comes from git, not from the request. */
export async function startDemoSiteAction(branch: string): Promise<{ ok: boolean; message: string }> {
  if (!(await isLocalRequest())) return { ok: false, message: "This can only be done from the computer the manager is running on." };
  return startDemoSite(branch);
}

export async function stopDemoSiteAction(branch: string): Promise<{ ok: boolean; message: string }> {
  if (!(await isLocalRequest())) return { ok: false, message: "This can only be done from the computer the manager is running on." };
  return stopDemoSite(branch);
}

/**
 * Changes settings that are already in a demo's .env. The demo is named by its branch and its folder comes
 * from git; `changes` holds only the settings that were edited. Everything is checked again on the server,
 * and the values (secrets included) are never logged or sent back.
 */
export async function updateDemoEnvAction(branch: string, changes: Record<string, unknown>): Promise<EnvEditResult> {
  if (!(await isLocalRequest())) return { ok: false, message: "This can only be done from the computer the manager is running on." };
  const demo = typeof branch === "string" ? await getDemo(branch) : null;
  if (!demo || demo.broken) return { ok: false, message: "That demo wasn't found. Refresh the page." };
  if (typeof changes !== "object" || changes === null || Array.isArray(changes)) return { ok: false, message: "Nothing to change." };

  console.info("[demo-env] update requested"); // never the demo's name or any value
  const result = await updateDemoEnvValues(demo.path, changes);
  console.info(`[demo-env] update ${result.ok ? "finished" : "failed"}`);

  revalidatePath("/", "layout");
  return result;
}

/** What removing a demo would delete, and what stops it. Read only: nothing is changed by asking. */
export async function getRemovalPlanAction(branch: string): Promise<RemovalPlan> {
  if (!(await isLocalRequest())) return { state: "forbidden" };
  if (typeof branch !== "string") return { state: "not-found" };
  return buildRemovalPlan(branch);
}

/**
 * Removes a demo, or only the parts that were ticked. The demo is named by its branch (its folder comes from git),
 * `selection` is four yes/no answers, and `confirmation` must be the branch typed out. Every rule is checked again
 * on the server in lib/demo-remove.ts, whatever the page showed.
 */
export async function removeDemoAction(branch: string, selection: unknown, confirmation: unknown): Promise<RemovalResult> {
  if (!(await isLocalRequest())) return { ok: false, message: "This can only be done from the computer the manager is running on.", steps: [], localRemoved: false };
  if (typeof branch !== "string") return { ok: false, message: "That demo wasn't found. Refresh the page.", steps: [], localRemoved: false };

  // Only a literal `true` counts as a yes. Anything else, or anything extra in the request, is ignored.
  const picked = (typeof selection === "object" && selection !== null ? selection : {}) as Record<string, unknown>;
  const chosen = { local: picked.local === true, application: picked.application === true, startPage: picked.startPage === true, assetFolder: picked.assetFolder === true };

  console.info("[demo-remove] requested"); // never the demo's name
  const result = await removeDemo(branch, chosen, confirmation);
  console.info(`[demo-remove] ${result.ok ? "finished" : "stopped"}`);

  // When the demo's folder is gone its page no longer exists, and refreshing it here would flash a 404 behind the
  // summary. The page refreshes the dashboard itself when it navigates away.
  if (!result.localRemoved) revalidatePath("/", "layout");
  return result;
}

/** Starts deleting what `yarn install` created in one demo's folder (node_modules and friends), in the background. The only input is the demo's branch; the folder comes from git. Progress: /api/free-space. */
export async function freeDemoSpaceAction(branch: string): Promise<FreeSpaceStart> {
  if (!(await isLocalRequest())) return { ok: false, message: "This can only be done from the computer the manager is running on." };
  console.info("[demo-free-space] requested"); // never the demo's name
  return startFreeDemoSpace(branch);
}
