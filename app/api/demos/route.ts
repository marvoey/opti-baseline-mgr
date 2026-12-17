import { demoLiveStates } from "@/lib/demo-sites";
import { isLocalRequest } from "@/lib/local-request";

/** Which demo websites are running right now, and the output of the ones started here. Local requests only. */
export async function GET() {
  if (!(await isLocalRequest())) return new Response("Forbidden", { status: 403 });
  return Response.json({ demos: await demoLiveStates() }, { headers: { "Cache-Control": "no-store" } });
}
