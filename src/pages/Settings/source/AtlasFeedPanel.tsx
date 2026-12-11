import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { getAtlasRuns, getAtlasSeries } from "../../../api/sources";
import type { AtlasMeasurementType, AtlasSeriesHour, Source } from "../../../api/sources/types";
import AtlasChart from "../../../components/SocialMediaPost/AtlasChart";
import AtlasRunsChart from "../../../components/SocialMediaPost/AtlasRunsChart";
import type { AtlasChartData } from "../../../components/SocialMediaPost/atlasTypes";
import { useFormatters } from "../../../utils/useFormatters";

const HOUR_MS = 60 * 60 * 1000;
const muted = "text-slate-500 dark:text-gray-400";
const card = "rounded border border-slate-300 bg-slate-50 p-3 dark:bg-gray-900";

const ms = (value: number | null | undefined) =>
  value === null || value === undefined ? "—" : `${Math.round(value)} ms`;

const Tile = ({ name, value, hint }: { name: string; value: string; hint?: string }) => (
  <div className={card} title={hint}>
    <p className={`text-xs ${muted}`}>{name}</p>
    <p className='text-lg font-semibold'>{value}</p>
  </div>
);

// Weighted mean of the hourly medians (weight = samples), for "average RTT".
const average = (hours: AtlasSeriesHour[]) => {
  const usable = hours.filter((h) => h.rttMedian !== null && h.ok > 0);
  const weight = usable.reduce((sum, h) => sum + h.ok, 0);
  return weight ? usable.reduce((sum, h) => sum + (h.rttMedian as number) * h.ok, 0) / weight : null;
};

const uptime = (hours: AtlasSeriesHour[]) => {
  const total = hours.reduce((sum, h) => sum + h.n, 0);
  return total ? hours.reduce((sum, h) => sum + h.ok, 0) / total : null;
};

// Anchor rows: status strip, tiles and an hourly chart, like an uptime monitor.
const AnchorPanel = ({ sourceId }: { sourceId: string }) => {
  const { formatDateTime } = useFormatters();
  const { data, isLoading, error } = useQuery(["atlas-series", sourceId], () => getAtlasSeries(sourceId, 7), {
    staleTime: 60 * 1000,
  });
  const [picked, setPicked] = useState<string | null>(null);

  const analysis = useMemo(() => {
    if (!data) return null;
    const nowHour = Math.floor(new Date(data.to).getTime() / HOUR_MS) * HOUR_MS;
    const lastDay = nowHour - 24 * HOUR_MS;
    const all = data.series.flatMap((s) => s.hours);
    const day = (hours: AtlasSeriesHour[]) => hours.filter((h) => new Date(h.hour).getTime() > lastDay);

    // 48 bars, one per hour: grey no data, red mostly failed, green otherwise.
    const strip = Array.from({ length: 48 }, (_, i) => {
      const start = nowHour - (47 - i) * HOUR_MS;
      const inHour = all.filter((h) => new Date(h.hour).getTime() === start);
      const n = inHour.reduce((sum, h) => sum + h.n, 0);
      const failed = inHour.reduce((sum, h) => sum + h.failed, 0);
      return { start, n, failed };
    });

    const latest = (hours: AtlasSeriesHour[]) =>
      [...hours].reverse().find((h) => h.n > 0 && h.rttMedian !== null) ?? null;

    return {
      strip,
      nowHour,
      lastResult: all.length ? Math.max(...all.filter((h) => h.n > 0).map((h) => new Date(h.hour).getTime())) : null,
      averageDay: average(day(all)),
      uptimeDay: uptime(day(all)),
      uptimeWeek: uptime(all),
      perSeries: data.series.map((s) => ({
        key: `${s.key}:${s.probeId}`,
        label: s.label,
        current: latest(s.hours)?.rttMedian ?? null,
        median: average(s.hours),
        hours: s.hours,
      })),
    };
  }, [data]);

  if (isLoading) return <p className={`text-sm ${muted}`}>Loading RTT history…</p>;
  if (error || !data || !analysis) return <p className={`text-sm ${muted}`}>RTT history is unavailable right now.</p>;
  if (data.series.every((s) => s.hours.length === 0)) {
    return (
      <p className={`text-sm ${muted}`}>
        No results stored yet. The first hourly values appear after the feed has polled for an hour.
      </p>
    );
  }

  const selectedKey = picked ?? analysis.perSeries.find((s) => s.current !== null)?.key ?? analysis.perSeries[0]?.key;
  const selected = analysis.perSeries.find((s) => s.key === selectedKey);
  const chart: AtlasChartData | null = selected
    ? {
        fromMs: new Date(data.from).getTime(),
        toMs: new Date(data.to).getTime(),
        alertStartMs: null,
        alertEndMs: null,
        disconnectedFromMs: null,
        series: [
          {
            key: "rtt",
            label: selected.label,
            points: selected.hours.map((h) => [
              new Date(h.hour).getTime(),
              h.rttMedian,
              h.n ? Math.round((h.failed / h.n) * 100) : 0,
            ]),
          },
        ],
      }
    : null;

  return (
    <div className='flex flex-col gap-3'>
      {data.probes.map((probe) => (
        <p key={probe.id} className='text-sm'>
          Probe {probe.id}
          {probe.asn ? ` (AS${probe.asn})` : ""}:{" "}
          <span
            className={
              probe.status === "Connected"
                ? "font-medium text-green-700"
                : probe.status
                ? "font-medium text-red-600"
                : muted
            }
          >
            {probe.status ?? "status unknown"}
          </span>
          {probe.statusSince ? (
            <span className={muted}> since {formatDateTime(new Date(probe.statusSince * 1000).toISOString())}</span>
          ) : null}
        </p>
      ))}

      <div>
        <p className={`mb-1 text-xs ${muted}`}>Last 48 hours (UTC, oldest first)</p>
        <div className='flex gap-0.5' role='img' aria-label='Hourly status for the last 48 hours'>
          {analysis.strip.map((bar) => {
            const color = bar.n === 0 ? "bg-slate-300 dark:bg-gray-600" : bar.failed / bar.n >= 0.5 ? "bg-red-500" : "bg-green-500";
            return (
              <span
                key={bar.start}
                className={`h-7 flex-1 rounded-sm ${color}`}
                title={`${new Date(bar.start).toISOString().slice(5, 16).replace("T", " ")} UTC: ${
                  bar.n ? `${bar.n - bar.failed} of ${bar.n} pings answered` : "no data"
                }`}
              />
            );
          })}
        </div>
      </div>

      <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'>
        <Tile name='Current RTT' value={ms(selected?.current)} hint='Latest hourly median of the selected target' />
        <Tile name='Average RTT (24h)' value={ms(analysis.averageDay)} hint='All targets together' />
        <Tile
          name='Uptime (24h)'
          value={analysis.uptimeDay === null ? "—" : `${(analysis.uptimeDay * 100).toFixed(1)}%`}
          hint='Share of pings that were answered'
        />
        <Tile
          name='Uptime (7 days)'
          value={analysis.uptimeWeek === null ? "—" : `${(analysis.uptimeWeek * 100).toFixed(1)}%`}
        />
      </div>
      <p className={`text-xs ${muted}`}>
        Last result: {analysis.lastResult ? formatDateTime(new Date(analysis.lastResult).toISOString()) : "none yet"}
      </p>

      <div className={card}>
        <label className='mb-2 flex items-center gap-2 text-sm'>
          Target
          <select
            className='rounded border border-slate-300 bg-white px-2 py-1 dark:bg-gray-800'
            value={selectedKey}
            onChange={(e) => setPicked(e.target.value)}
          >
            {analysis.perSeries.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        {chart && <AtlasChart chart={chart} height={220} compact />}
      </div>

      <table className='w-full text-left text-sm'>
        <thead className={muted}>
          <tr>
            <th className='font-normal'>Target</th>
            <th className='font-normal'>Current</th>
            <th className='font-normal'>7 day average</th>
          </tr>
        </thead>
        <tbody>
          {analysis.perSeries.map((s) => (
            <tr key={s.key}>
              <td>{s.label}</td>
              <td>{ms(s.current)}</td>
              <td>{ms(s.median)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

// All-probe rows: the most recent runs, from the saved summaries.
const RunsPanel = ({ sourceId, rows }: { sourceId: string; rows: { label: string; measurementId?: number; measurementType: AtlasMeasurementType }[] }) => {
  const { formatDateTime } = useFormatters();
  const { data, isLoading } = useQuery(["atlas-runs", sourceId], () => getAtlasRuns(sourceId), { staleTime: 60 * 1000 });
  if (isLoading) return <p className={`text-sm ${muted}`}>Loading recent runs…</p>;
  if (!data || data.length === 0) {
    return <p className={`text-sm ${muted}`}>No runs stored yet. A run is saved once its results have come in.</p>;
  }
  return (
    <div className='flex flex-col gap-4'>
      {rows.map((row) => (
        <div key={row.measurementId} className={card}>
          <p className='mb-1 text-sm font-medium'>{row.label}</p>
          <AtlasRunsChart sourceId={sourceId} measurementId={row.measurementId as number} type={row.measurementType} />
        </div>
      ))}
    <div className='overflow-x-auto'>
      <table className='w-full text-left text-sm'>
        <thead className={muted}>
          <tr>
            <th className='pr-3 font-normal'>Run</th>
            <th className='pr-3 font-normal'>Measurement</th>
            <th className='pr-3 font-normal'>Probes</th>
            <th className='pr-3 font-normal'>Success</th>
            <th className='font-normal'>Median</th>
          </tr>
        </thead>
        <tbody>
          {data.map((run) => (
            <tr key={`${run.measurementId}:${run.bucketStart}`}>
              <td className='pr-3'>{formatDateTime(new Date(run.bucketStart * 1000).toISOString())}</td>
              <td className='pr-3'>{run.label}</td>
              <td className='pr-3'>{run.probesReported}</td>
              <td className='pr-3'>
                {run.probesReported === 0
                  ? "no results"
                  : run.successRate === null
                  ? "—"
                  : `${Math.round(run.successRate * 100)}%`}
              </td>
              <td>{ms(run.medianRtt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </div>
  );
};

const AtlasFeedPanel = ({ source }: { source: Source }) => {
  const rows = (source.atlasMeasurements || []).filter((row) => row.measurementId);
  const hasAnchor = rows.some((row) => row.probeIds && row.probeIds.length > 0);
  const hasRuns = rows.some((row) => !row.probeIds || row.probeIds.length === 0);
  if (!rows.length) return null;
  return (
    <div className='flex flex-col gap-4'>
      {hasAnchor && (
        <section className='flex flex-col gap-2'>
          <h3 className='text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-gray-400'>Anchor round trip time</h3>
          <AnchorPanel sourceId={source._id} />
        </section>
      )}
      {hasRuns && (
        <section className='flex flex-col gap-2'>
          <h3 className='text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-gray-400'>Recent runs</h3>
          <RunsPanel sourceId={source._id} rows={rows.filter((row) => !row.probeIds || row.probeIds.length === 0)} />
        </section>
      )}
    </div>
  );
};

export default AtlasFeedPanel;
