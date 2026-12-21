"use client";

import { useMemo, useState } from "react";
import type { Demo } from "@/lib/demos";
import { deriveDemoStatus, useLiveStates } from "./DemoLive";
import DemoRow from "./DemoRow";
import { useDiskUsage } from "./DiskUsage";
import s from "../home.module.css";

type SortKey = "name" | "server" | "port" | "branch" | "disk" | "deployed";
type Direction = "asc" | "desc";
type ServerFilter = "all" | "running" | "stopped";

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "name", label: "Demo" },
  { key: "server", label: "Local Server" },
  { key: "port", label: "Port" },
  { key: "branch", label: "Branch" },
  { key: "disk", label: "Disk space" },
  { key: "deployed", label: "Deployed URL" },
];

const text = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });

/** The list view: a filter on the local server, and a header on every column that sorts it. */
export default function DemoTable({ demos }: { demos: Demo[] }) {
  const live = useLiveStates();
  const disk = useDiskUsage();
  const [filter, setFilter] = useState<ServerFilter>("all");
  const [sort, setSort] = useState<{ key: SortKey; direction: Direction }>({ key: "name", direction: "asc" });

  const rows = useMemo(() => {
    const sizeOf = (demo: Demo) => (disk.status === "ok" ? (disk.usage.demos[demo.path] ?? null) : null);
    const withState = demos.map((demo) => ({ demo, state: deriveDemoStatus(demo, live?.[demo.branch]) }));
    const shown = withState.filter(({ state }) => filter === "all" || (filter === "running" ? state.up : !state.up));
    const sign = sort.direction === "asc" ? 1 : -1;
    return shown.sort((a, b) => {
      // A demo with no value (no port, no deployed URL) goes last whichever way the column is sorted.
      const empty = (row: typeof a) => (sort.key === "port" ? row.demo.port === null : sort.key === "deployed" ? row.demo.deployedUrl === null : sort.key === "disk" ? sizeOf(row.demo) === null : false);
      if (empty(a) !== empty(b)) return empty(a) ? 1 : -1;
      let result = 0;
      if (sort.key === "name") result = text(a.demo.name, b.demo.name);
      else if (sort.key === "branch") result = text(a.demo.branch, b.demo.branch);
      else if (sort.key === "port") result = (a.demo.port ?? 0) - (b.demo.port ?? 0);
      else if (sort.key === "disk") result = (sizeOf(a.demo) ?? 0) - (sizeOf(b.demo) ?? 0);
      else if (sort.key === "deployed") result = text(a.demo.deployedUrl ?? "", b.demo.deployedUrl ?? "");
      else result = a.state.rank - b.state.rank;
      return (result || text(a.demo.name, b.demo.name)) * (result ? sign : 1);
    });
  }, [demos, live, disk, filter, sort]);

  const toggleSort = (key: SortKey) => setSort((current) => ({ key, direction: current.key === key && current.direction === "asc" ? "desc" : "asc" }));

  return (
    <>
      <div className={s.listTools}>
        <label className={s.filterLabel}>
          Local Server
          <select className={s.filterSelect} value={filter} onChange={(e) => setFilter(e.target.value as ServerFilter)}>
            <option value="all">All</option>
            <option value="running">Running</option>
            <option value="stopped">Stopped</option>
          </select>
        </label>
        <span className={s.muted} role="status">
          {rows.length === demos.length ? `${demos.length} ${demos.length === 1 ? "demo" : "demos"}` : `${rows.length} of ${demos.length} demos`}
        </span>
      </div>

      <div className={s.demoTableWrap}>
        <table className={s.demoTable}>
          <colgroup>
            <col className={s.colName} />
            <col className={s.colServer} />
            <col className={s.colPort} />
            <col className={s.colBranch} />
            <col className={s.colDisk} />
            <col className={s.colDeployed} />
            <col className={s.colActions} />
          </colgroup>
          <thead>
            <tr>
              {COLUMNS.map(({ key, label }) => {
                const active = sort.key === key;
                return (
                  <th key={key} scope="col" aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}>
                    <button type="button" className={s.sortButton} onClick={() => toggleSort(key)}>
                      {label}
                      <span className={active ? s.sortArrow : `${s.sortArrow} ${s.sortArrowIdle}`} aria-hidden="true">
                        {active ? (sort.direction === "asc" ? "▲" : "▼") : "↕"}
                      </span>
                    </button>
                  </th>
                );
              })}
              <th scope="col">
                <span className={s.srOnly}>Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length + 1}>No demos match this filter.</td>
              </tr>
            ) : (
              rows.map(({ demo }) => <DemoRow key={demo.path} demo={demo} />)
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
