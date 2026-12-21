/** Progress of "Free disk space" per demo folder, kept in memory while the server runs. Separate so other modules can ask without importing the deleting code. */
export type FreeSpaceProgress = {
  state: "running" | "done" | "failed";
  phase: "counting" | "deleting";
  filesTotal: number;
  filesDone: number;
  bytesFreed: number;
  message: string;
  updatedAt: number;
};

export const freeSpaceTasks = new Map<string, FreeSpaceProgress>();

export const isFreeingSpace = (dir: string): boolean => freeSpaceTasks.get(dir)?.state === "running";
