import { useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { AtlasChartData } from "./atlasTypes";

// One colour per series, validated for light and dark backgrounds.
const SERIES_COLORS = ["#e0457b", "#2f7fc1", "#ed9b40", "#33a02c", "#7c5cc4", "#6b7280"];

const DAY_MS = 24 * 60 * 60 * 1000;
const muted = "text-sm text-slate-500 dark:text-gray-400";

// Hourly times are UTC, like the Atlas buckets they come from.
const fmtDay = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { timeZone: "UTC", month: "short", day: "numeric" });
const fmtStamp = (ms: number) => {
  const d = new Date(ms);
  return `${fmtDay(ms)} ${String(d.getUTCHours()).padStart(2, "0")}:00 UTC`;
};

interface IProps {
  chart: AtlasChartData;
  height?: number;
  // The window the zoom buttons start from; defaults to the whole stored range.
  compact?: boolean;
}

// Hourly RTT per target: legend click-to-toggle, a red band for the alert window and a
// grey band where the probe was disconnected, with zoom in/out/reset.
const AtlasChart = ({ chart, height = 300, compact = false }: IProps) => {
  const [hidden, setHidden] = useState<string[]>([]);
  const [zoom, setZoom] = useState<[number, number] | null>(null);

  const rows = useMemo(() => {
    const byHour = new Map<number, Record<string, number | null>>();
    chart.series.forEach((series) => {
      series.points.forEach(([hour, rtt]) => {
        const row = byHour.get(hour) ?? {};
        row[series.key] = rtt;
        byHour.set(hour, row);
      });
    });
    return [...byHour.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([hour, values]) => ({ hour, ...values }));
  }, [chart]);

  const fullDomain: [number, number] = [chart.fromMs, chart.toMs];
  const domain = zoom ?? fullDomain;
  const span = domain[1] - domain[0];

  const zoomBy = (factor: number) => {
    const mid = (domain[0] + domain[1]) / 2;
    const half = Math.max(span * factor, 6 * 60 * 60 * 1000) / 2;
    setZoom([Math.max(fullDomain[0], mid - half), Math.min(fullDomain[1], mid + half)]);
  };

  const toggle = (key: string) =>
    setHidden((current) => (current.includes(key) ? current.filter((k) => k !== key) : [...current, key]));

  if (rows.length === 0) return <p className={muted}>No RTT data was stored for this alert.</p>;

  const alertEnd = chart.alertEndMs ?? chart.toMs;
  const disconnectedFrom = chart.disconnectedFromMs;

  return (
    <div>
      <div className='mb-1 flex items-center justify-between gap-2'>
        <p className={muted}>Round trip time per hour (ms), UTC</p>
        <div className='flex gap-2 text-xs'>
          <button type='button' className='underline' onClick={() => zoomBy(0.5)} aria-label='Zoom in'>
            Zoom in
          </button>
          <button type='button' className='underline' onClick={() => zoomBy(2)} aria-label='Zoom out'>
            Zoom out
          </button>
          <button type='button' className='underline' onClick={() => setZoom(null)} aria-label='Reset zoom'>
            Reset
          </button>
        </div>
      </div>
      <div style={{ width: "100%", height }}>
        <ResponsiveContainer>
          <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
            <CartesianGrid strokeDasharray='3 3' stroke='currentColor' strokeOpacity={0.15} />
            <XAxis
              dataKey='hour'
              type='number'
              scale='time'
              domain={domain}
              allowDataOverflow
              tickFormatter={(ms: number) => (span > 3 * DAY_MS ? fmtDay(ms) : fmtStamp(ms))}
              tick={{ fontSize: 11 }}
            />
            <YAxis tick={{ fontSize: 11 }} width={44} allowDataOverflow />
            <Tooltip
              labelFormatter={(ms) => fmtStamp(Number(ms))}
              formatter={(value, name) => [value === null ? "no data" : `${value} ms`, name]}
            />
            {chart.alertStartMs && (
              <ReferenceArea
                x1={chart.alertStartMs}
                x2={disconnectedFrom ? Math.min(alertEnd, chart.toMs) : alertEnd}
                fill='#dc2626'
                fillOpacity={0.12}
                label={compact ? undefined : { value: "alert", fontSize: 11, fill: "#dc2626", position: "insideTopRight" }}
              />
            )}
            {disconnectedFrom && (
              <ReferenceArea
                x1={disconnectedFrom}
                x2={chart.toMs}
                fill='#9ca3af'
                fillOpacity={0.25}
                label={{ value: "disconnected", fontSize: 11, fill: "#6b7280", angle: -90, position: "insideRight" }}
              />
            )}
            {chart.series.map((series, i) => (
              <Line
                key={series.key}
                name={series.label}
                dataKey={series.key}
                type='monotone'
                stroke={SERIES_COLORS[i % SERIES_COLORS.length]}
                strokeWidth={2}
                dot={false}
                hide={hidden.includes(series.key)}
                connectNulls={false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ul className='mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm'>
        {chart.series.map((series, i) => {
          const off = hidden.includes(series.key);
          return (
            <li key={series.key}>
              <button
                type='button'
                onClick={() => toggle(series.key)}
                aria-pressed={!off}
                className={`inline-flex items-center gap-1.5 ${off ? "opacity-40" : ""}`}
              >
                <span
                  className='inline-block h-2.5 w-2.5 rounded-full'
                  style={{ background: SERIES_COLORS[i % SERIES_COLORS.length] }}
                />
                {series.label}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default AtlasChart;
