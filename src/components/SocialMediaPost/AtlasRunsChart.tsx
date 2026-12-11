import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

import { getAtlasRuns } from "../../api/sources";
import { ATLAS_TYPE_TEXT } from "./atlasText";
import type { AtlasRunType } from "./atlasTypes";

const GREEN = "#16a34a";
const RED = "#dc2626";
const GREY = "#9ca3af";
const AMBER = "#d97706";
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
  type: AtlasRunType;
  // End of the window in epoch seconds; defaults to now.
  endSec?: number;
  hours?: number;
  // Which graphs to draw. A slow run still gets replies, so only the time graph shows it.
  showProbes?: boolean;
  showTime?: boolean;
  // For the time graph: the usual value, and when the alert covers.
  usualMs?: number;
  alertFromSec?: number;
  alertToSec?: number;
}

// The last day of runs of one all-probe measurement. In the probe graph, green is the
// probes that replied (or resolved the name), red the probes that did not, and a full
// grey bar is a run where no probe reported at all.
const AtlasRunsChart = ({
  sourceId, measurementId, type, endSec, hours = 24,
  showProbes = true, showTime = false, usualMs, alertFromSec, alertToSec,
}: IProps) => {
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
      replied: run.okCount - (run.invalidCount ?? 0),
      invalid: run.invalidCount ?? 0,
      failed: run.probesReported - run.okCount,
      silent: run.probesReported === 0 ? peak : 0,
      reported: run.probesReported,
      rtt: typeof run.medianRtt === "number" ? Math.round(run.medianRtt) : null,
    }));
  }, [data, endSec, hours]);

  const { ok, bad, time } = ATLAS_TYPE_TEXT[type] ?? ATLAS_TYPE_TEXT.ping;
  const inAlert = (start: number) =>
    alertFromSec !== undefined && start >= alertFromSec && (alertToSec === undefined || start < alertToSec);

  if (isLoading) return <p className='text-sm text-slate-500 dark:text-gray-400'>Loading the last {hours} hours…</p>;
  if (rows.length === 0) {
    return <p className='text-sm text-slate-500 dark:text-gray-400'>No runs stored for the last {hours} hours.</p>;
  }

  return (
    <div className='space-y-3'>
      {showTime && (
        <div>
          <p className='mb-1 text-sm text-slate-500 dark:text-gray-400'>
            {time} per run in ms, last {hours} hours (UTC)
          </p>
          <div style={{ width: "100%", height: 200 }}>
            <ResponsiveContainer>
              <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray='3 3' stroke='currentColor' strokeOpacity={0.15} />
                <XAxis dataKey='label' tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} width={40} />
                <Tooltip
                  formatter={(value) => [`${value} ms`, time]}
                  labelFormatter={(_, payload) => (payload?.[0] ? stamp((payload[0].payload as { start: number }).start) : "")}
                />
                {usualMs !== undefined && (
                  <ReferenceLine
                    y={usualMs}
                    stroke={GREY}
                    strokeDasharray='6 4'
                    label={{ value: `usual ${Math.round(usualMs)} ms`, fontSize: 11, fill: "#6b7280", position: "insideBottomLeft" }}
                  />
                )}
                <Line
                  dataKey='rtt'
                  stroke={GREEN}
                  strokeWidth={2}
                  isAnimationActive={false}
                  dot={(dot: { cx?: number; cy?: number; payload: { start: number; rtt: number | null } }) => (
                    <circle
                      key={dot.payload.start}
                      cx={dot.cx}
                      cy={dot.cy}
                      r={dot.payload.rtt === null ? 0 : inAlert(dot.payload.start) ? 4 : 2}
                      fill={inAlert(dot.payload.start) ? RED : GREEN}
                    />
                  )}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <ul className='mt-1 flex flex-wrap gap-x-4 text-sm'>
            {[
              [time, GREEN],
              ...(alertFromSec === undefined ? [] : [["During the alert", RED]]),
              ...(usualMs === undefined ? [] : [["Usual value", GREY]]),
            ].map(([name, color]) => (
              <li key={name} className='inline-flex items-center gap-1.5'>
                <span className='inline-block h-2.5 w-2.5 rounded-sm' style={{ background: color }} />
                {name}
              </li>
            ))}
          </ul>
        </div>
      )}
      {showProbes && (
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
                <Bar dataKey='replied' name={type === "sslcert" ? "Valid certificate" : ok} stackId='run' fill={GREEN} isAnimationActive={false} />
                {type === "sslcert" && (
                  <Bar dataKey='invalid' name='Invalid certificate' stackId='run' fill={AMBER} isAnimationActive={false} />
                )}
                <Bar dataKey='failed' name={bad} stackId='run' fill={RED} isAnimationActive={false} />
                <Bar dataKey='silent' name='No probe reported' stackId='run' fill={GREY} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <ul className='mt-1 flex flex-wrap gap-x-4 text-sm'>
            {[
              [type === "sslcert" ? "Valid certificate" : ok, GREEN],
              ...(type === "sslcert" ? [["Invalid certificate", AMBER]] : []),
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
      )}
    </div>
  );
};

export default AtlasRunsChart;
