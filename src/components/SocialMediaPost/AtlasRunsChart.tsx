import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { getAtlasRuns } from "../../api/sources";

const GREEN = "#16a34a";
const RED = "#dc2626";
const GREY = "#9ca3af";
const HOUR_S = 60 * 60;

const stamp = (sec: number) => {
  const d = new Date(sec * 1000);
  return `${d.toLocaleDateString(undefined, { timeZone: "UTC", month: "short", day: "numeric" })} ${String(
    d.getUTCHours()
  ).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} UTC`;
};

interface IProps {
  sourceId: string;
  measurementId: number;
  type: "ping" | "dns";
  // End of the window in epoch seconds; defaults to now.
  endSec?: number;
  hours?: number;
}

// The last day of runs of one all-probe measurement. One bar per run: green is the
// probes that replied (or resolved the name), red the probes that did not, and a full
// grey bar is a run where no probe reported at all.
const AtlasRunsChart = ({ sourceId, measurementId, type, endSec, hours = 24 }: IProps) => {
  const { data, isLoading } = useQuery(
    ["atlas-runs", sourceId, measurementId],
    () => getAtlasRuns(sourceId, measurementId),
    { staleTime: 60 * 1000, enabled: !!sourceId }
  );

  const rows = useMemo(() => {
    const end = endSec ?? Math.floor(Date.now() / 1000);
    const runs = (data ?? [])
      .filter((run) => run.bucketStart <= end && run.bucketStart > end - hours * HOUR_S)
      .sort((a, b) => a.bucketStart - b.bucketStart);
    const peak = Math.max(1, ...runs.map((run) => run.probesReported));
    return runs.map((run) => ({
      start: run.bucketStart,
      label: stamp(run.bucketStart).slice(-9, -4),
      replied: run.okCount,
      failed: run.probesReported - run.okCount,
      silent: run.probesReported === 0 ? peak : 0,
      reported: run.probesReported,
    }));
  }, [data, endSec, hours]);

  const ok = type === "dns" ? "Resolved" : "Replied";
  const bad = type === "dns" ? "Did not resolve" : "No reply";

  if (isLoading) return <p className='text-sm text-slate-500 dark:text-gray-400'>Loading the last {hours} hours…</p>;
  if (rows.length === 0) {
    return <p className='text-sm text-slate-500 dark:text-gray-400'>No runs stored for the last {hours} hours.</p>;
  }

  return (
    <div>
      <p className='mb-1 text-sm text-slate-500 dark:text-gray-400'>Probes per run, last {hours} hours (UTC)</p>
      <div style={{ width: "100%", height: 180 }}>
        <ResponsiveContainer>
          <BarChart data={rows} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid strokeDasharray='3 3' stroke='currentColor' strokeOpacity={0.15} />
            <XAxis dataKey='label' tick={{ fontSize: 11 }} />
            <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={32} />
            <Tooltip
              formatter={(value, name) => [value, name]}
              labelFormatter={(_, payload) => (payload?.[0] ? stamp((payload[0].payload as { start: number }).start) : "")}
            />
            <Bar dataKey='replied' name={ok} stackId='run' fill={GREEN} isAnimationActive={false} />
            <Bar dataKey='failed' name={bad} stackId='run' fill={RED} isAnimationActive={false} />
            <Bar dataKey='silent' name='No probe reported' stackId='run' fill={GREY} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ul className='mt-1 flex flex-wrap gap-x-4 text-sm'>
        {[
          [ok, GREEN],
          [bad, RED],
          ["No probe reported", GREY],
        ].map(([name, color]) => (
          <li key={name} className='inline-flex items-center gap-1.5'>
            <span className='inline-block h-2.5 w-2.5 rounded-sm' style={{ background: color }} />
            {name}
          </li>
        ))}
      </ul>
    </div>
  );
};

export default AtlasRunsChart;
