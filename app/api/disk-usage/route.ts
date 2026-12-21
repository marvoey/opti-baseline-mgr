import { getDiskUsage } from "@/lib/disk-usage";
import { isLocalRequest } from "@/lib/local-request";

/** Disk space used by each demo, the base code and the manager. Local requests only. `?refresh=1` measures again. */
export async function GET(request: Request) {
  if (!(await isLocalRequest())) return new Response("Forbidden", { status: 403 });
  const refresh = new URL(request.url).searchParams.get("refresh") === "1";
  return Response.json(await getDiskUsage(refresh), { headers: { "Cache-Control": "no-store" } });
}
