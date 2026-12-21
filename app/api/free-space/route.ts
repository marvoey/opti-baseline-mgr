import { freeSpaceProgress } from "@/lib/demo-free-space";
import { getDemo } from "@/lib/demos";
import { isLocalRequest } from "@/lib/local-request";

/** How far "Free disk space" has got for one demo: `?branch=<branch>`. The folder comes from git's list, never from the request. Local requests only. */
export async function GET(request: Request) {
  if (!(await isLocalRequest())) return new Response("Forbidden", { status: 403 });
  const branch = new URL(request.url).searchParams.get("branch");
  const demo = branch ? await getDemo(branch) : null;
  const progress = demo ? freeSpaceProgress(demo.path) : null;
  return Response.json({ progress }, { headers: { "Cache-Control": "no-store" } });
}
