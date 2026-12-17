import { readFileSync } from "node:fs";

/**
 * Which kind of computer the manager is running on. It matters because the commands differ:
 *  - "windows": native Windows (Node reports win32). No process groups, `;` in PATH, taskkill to stop things.
 *  - "wsl": Linux inside Windows. Node reports linux, so it behaves like Linux, but paths and VS Code links differ.
 *  - "mac" / "linux": the usual Unix behaviour.
 */
export type Platform = "windows" | "wsl" | "mac" | "linux";

function detect(): Platform {
  if (process.platform === "win32") return "windows";
  if (process.platform === "darwin") return "mac";
  if (process.env.WSL_DISTRO_NAME || process.env.WSL_INTEROP) return "wsl";
  try {
    if (/microsoft/i.test(readFileSync("/proc/version", "utf8"))) return "wsl";
  } catch {
    // not readable: plain Linux
  }
  return "linux";
}

export const PLATFORM: Platform = detect();
export const IS_NATIVE_WINDOWS = PLATFORM === "windows";

/** How the setup is named in the setup guide. */
export const PLATFORM_LABEL: Record<Platform, string> = {
  windows: "Windows (PowerShell)",
  wsl: "Windows with WSL (Ubuntu)",
  mac: "Mac",
  linux: "Linux",
};
