import { headers } from "next/headers";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function hostnameOf(hostHeader: string): string {
  // "localhost:3003" -> "localhost", "[::1]:3003" -> "[::1]"
  return (hostHeader.startsWith("[") ? hostHeader.slice(0, hostHeader.indexOf("]") + 1) : hostHeader.split(":")[0]).toLowerCase();
}

/**
 * True only when the request was addressed to this computer (and, when the browser sent an
 * Origin, came from a page on this computer). The manager changes files on disk, so it must
 * not act on requests that arrive over the network or through a rebound domain name.
 */
export async function isLocalRequest(): Promise<boolean> {
  const h = await headers();
  const host = h.get("host");
  if (!host || !LOCAL_HOSTS.has(hostnameOf(host))) return false;

  const origin = h.get("origin");
  if (origin) {
    try {
      if (!LOCAL_HOSTS.has(hostnameOf(new URL(origin).host))) return false;
    } catch {
      return false;
    }
  }
  return true;
}
