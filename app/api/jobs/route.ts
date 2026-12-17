import { readEnvPort } from "@/lib/base-repo";
import { snapshots } from "@/lib/jobs";
import { isLocalRequest } from "@/lib/local-request";

/** Live state and output of the setup commands. Local requests only; output is already scrubbed of secrets. */
export async function GET() {
  if (!(await isLocalRequest())) return new Response("Forbidden", { status: 403 });
  return Response.json({ jobs: snapshots(), port: await readEnvPort() }, { headers: { "Cache-Control": "no-store" } });
}
