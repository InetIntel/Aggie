import { useQuery } from "@tanstack/react-query";

import TagBadge from "../Tags/TagBadge";
import type { Tag } from "../../api/tags/types";
import type { Report } from "../../api/reports/types";
import { getTags } from "../../api/tags";
import { useFormatters } from "../../utils/useFormatters";
import AtlasChart from "./AtlasChart";
import AtlasRunsChart from "./AtlasRunsChart";
import { useAtlasChart } from "./useAtlasChart";
import { atlasKindToNameColor } from "./reportParser";
import { ATLAS_TYPE_TEXT, certProblemText, outcomeText } from "./atlasText";
import type { AtlasRaw } from "./atlasTypes";

const label = "text-slate-500 dark:text-gray-400";
const section = "border-t border-slate-200 pt-3 text-sm dark:border-gray-700";

const ms = (value?: number | null) => (value === null || value === undefined ? "—" : `${Math.round(value)} ms`);
const pct = (value?: number | null) => (value === null || value === undefined ? "—" : `${Math.round(value * 100)}%`);

const Fact = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <div>
    <dt className={label}>{name}</dt>
    <dd className='font-medium'>{children}</dd>
  </div>
);

// Targets (anchor rows) that spiked or failed, with the usual and the peak RTT.
const AffectedTable = ({ raw }: { raw: AtlasRaw }) => {
  const rows = raw.affected ?? [];
  if (!rows.length) return null;
  return (
    <div className={section}>
      <p className={`${label} mb-1`}>Affected targets</p>
      <div className='overflow-x-auto'>
        <table className='w-full text-left'>
          <thead className={label}>
            <tr>
              <th className='pr-3 font-normal'>Target</th>
              <th className='pr-3 font-normal'>IP</th>
              <th className='pr-3 font-normal'>Usual RTT</th>
              <th className='pr-3 font-normal'>Peak RTT</th>
              <th className='pr-3 font-normal'>Factor</th>
              <th className='font-normal'>Failed</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className='align-top'>
                <td className='pr-3 font-medium'>{row.label}</td>
                <td className='pr-3'>{row.af ? `v${row.af}` : "—"}</td>
                <td className='pr-3'>{ms(row.baseline)}</td>
                <td className='pr-3'>{ms(row.peak)}</td>
                <td className='pr-3'>{row.factor ? `${row.factor.toFixed(1)}x` : "—"}</td>
                <td>{row.failedShare ? pct(row.failedShare) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// Whether names were resolving at the time: the anchor's own system tags, and the
// latest DNS measurement run if it had probes in this network. Context, not a cause.
const NameResolution = ({ raw }: { raw: AtlasRaw }) => {
  const { formatDateTime } = useFormatters();
  if (!raw.dns) return null;
  const { probeTags, measurement } = raw.dns;
  const yes = (value: boolean) => (value ? "yes" : "no");
  return (
    <div className={section}>
      <p className={`${label} mb-1`}>Name resolution</p>
      <ul className='list-disc pl-5'>
        <li>
          Anchor tags: resolves A {yes(probeTags.resolvesA)}, resolves AAAA {yes(probeTags.resolvesAAAA)}, IPv4 works{" "}
          {yes(probeTags.ipv4Works)}, IPv6 works {yes(probeTags.ipv6Works)}
        </li>
        <li>
          {measurement
            ? `DNS measurement ${measurement.measurementId}: ${measurement.resolved} of ${measurement.probesInAs} probes in this network resolved the name (run at ${formatDateTime(
                new Date(measurement.bucketStart * 1000).toISOString()
              )})`
            : "No DNS measurement data for this network."}
        </li>
      </ul>
      <p className={`${label} mt-1 text-xs`}>
        An unreachable target can have causes other than DNS blocking.
      </p>
    </div>
  );
};

// What came back from an SSL certificate run: the certificates seen and what is wrong with them.
const Certificates = ({ raw }: { raw: AtlasRaw }) => {
  const { formatDateTime } = useFormatters();
  const certs = raw.summary?.certs ?? [];
  if (!certs.length) return null;
  return (
    <div className={section}>
      <p className={`${label} mb-1`}>Certificates received</p>
      <div className='overflow-x-auto'>
        <table className='w-full text-left'>
          <thead className={label}>
            <tr>
              <th className='pr-3 font-normal'>Issued to</th>
              <th className='pr-3 font-normal'>Issued by</th>
              <th className='pr-3 font-normal'>Valid until</th>
              <th className='pr-3 font-normal'>Probes</th>
              <th className='font-normal'>Problems</th>
            </tr>
          </thead>
          <tbody>
            {certs.map((cert) => (
              <tr key={cert.fingerprint} className='align-top' title={`SHA-256 ${cert.fingerprint}`}>
                <td className='pr-3 break-all'>{cert.subject}</td>
                <td className='pr-3 break-all'>{cert.issuer}</td>
                <td className='pr-3'>{formatDateTime(cert.validTo, "Unknown")}</td>
                <td className='pr-3'>{cert.count}</td>
                <td className='font-medium'>
                  {cert.problems.length ? cert.problems.map(certProblemText).join(", ") : "None"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// All-probe measurement runs and the alerts raised from them.
const RunDetail = ({ raw, report }: { raw: AtlasRaw; report: Report }) => {
  const summary = raw.summary;
  const { formatDateTime } = useFormatters();
  if (!summary) return null;
  const usual = raw.reasons?.find((r) => typeof r.expected === "number")?.expected as number | undefined;
  const type = raw.measurementType ?? "ping";
  const text = ATLAS_TYPE_TEXT[type] ?? ATLAS_TYPE_TEXT.ping;
  const isDns = type === "dns";
  const slow = raw.reasons?.find((r) => r.kind === "rtt_spike");
  const isAlert = raw.kind !== "run_summary";
  const toSec = (value?: string | null) => (value ? Math.floor(new Date(value).getTime() / 1000) : undefined);
  const alertFromSec = isAlert ? toSec(report.outageStartedAt) : undefined;
  const alertToSec = isAlert && !report.isOutageOngoing ? toSec(report.outageEndedAt) : undefined;
  // An alert's graph runs on past its first run, so the whole event is in view.
  const chartEndSec = !isAlert
    ? (raw.bucketStart ?? 0) + (raw.interval ?? 0)
    : alertToSec === undefined ? undefined : alertToSec + 3 * 60 * 60;
  return (
    <>
      <dl className='grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-200 pt-3 text-sm dark:border-gray-700'>
        <Fact name='Measurement'>
          {raw.label} ({raw.measurementId})
        </Fact>
        <Fact name={text.target}>{raw.target ?? "—"}</Fact>
        <Fact name='Run'>
          {raw.bucketStart ? formatDateTime(new Date(raw.bucketStart * 1000).toISOString()) : "—"}
        </Fact>
        <Fact name='Probes reported'>
          {summary.probesReported}
          {usual ? ` (usually about ${Math.round(usual)})` : ""}
        </Fact>
        <Fact name={text.ok}>
          {summary.okCount} ({pct(summary.successRate)})
        </Fact>
        <Fact name={text.bad}>{summary.failCount}</Fact>
        {type === "sslcert" && <Fact name='Invalid certificate'>{summary.invalidCount ?? 0}</Fact>}
        <Fact name={text.time}>{ms(summary.medianRtt)}</Fact>
        {raw.measurementStatus && <Fact name='Measurement status'>{raw.measurementStatus}</Fact>}
      </dl>

      {raw.sourceId && raw.measurementId && (
        <div className={section}>
          <AtlasRunsChart
            sourceId={raw.sourceId}
            measurementId={raw.measurementId}
            type={type}
            endSec={chartEndSec}
            showTime={!!slow}
            showProbes={!slow || (raw.reasons?.length ?? 0) > 1}
            usualMs={typeof slow?.baseline === "number" ? slow.baseline : undefined}
            alertFromSec={alertFromSec}
            alertToSec={alertToSec}
          />
        </div>
      )}

      {summary.asns.length > 0 && (
        <div className={section}>
          <p className={`${label} mb-1`}>By network</p>
          <table className='w-full text-left'>
            <thead className={label}>
              <tr>
                <th className='pr-3 font-normal'>ASN</th>
                <th className='pr-3 font-normal'>Probes</th>
                <th className='pr-3 font-normal'>{text.ok}</th>
                {type === "sslcert" && <th className='font-normal'>Invalid certificate</th>}
              </tr>
            </thead>
            <tbody>
              {summary.asns.map((row) => (
                <tr key={String(row.asn)}>
                  <td className='pr-3 font-medium'>{row.asn ? `AS${row.asn}` : "Unknown"}</td>
                  <td className='pr-3'>{row.reported}</td>
                  <td className='pr-3'>{row.ok}</td>
                  {type === "sslcert" && <td>{row.invalid ?? 0}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {type === "sslcert" && <Certificates raw={raw} />}

      {summary.outcomes && (
        <div className={section}>
          <p className={`${label} mb-1`}>What the probes got</p>
          <p>
            {Object.entries(summary.outcomes)
              .map(([outcome, count]) => `${outcomeText(outcome)}: ${count}`)
              .join(", ")}
          </p>
        </div>
      )}

      {isDns && summary.resolverOutcomes && (
        <div className={section}>
          <p className={`${label} mb-1`}>What each resolver did</p>
          <p>
            {Object.entries(summary.resolverOutcomes)
              .map(([outcome, count]) => `${outcome === "ok" ? "Answered" : outcomeText(outcome)}: ${count}`)
              .join(", ")}
          </p>
          {summary.answers && summary.answers.length > 0 && (
            <p className='mt-1'>
              Addresses returned:{" "}
              {summary.answers.map((a) => `${a.address} (${a.count})`).join(", ")}
              {summary.differentAnswers && summary.differentAnswers.length > 0 && (
                <span className={label}> · different from the usual {summary.expectedAnswer}</span>
              )}
            </p>
          )}
        </div>
      )}
    </>
  );
};

const AtlasEvent = ({ report }: { report: Report }) => {
  const { formatDateTime } = useFormatters();
  const { data: allTags } = useQuery(["tags"], getTags, { staleTime: 40000 });
  const raw = report.metadata?.rawAPIResponse as unknown as AtlasRaw | undefined;
  const isAnchor = raw?.mode === "anchor";
  const { chart, loading } = useAtlasChart(report);
  const reportTags = (report.smtcTags || [])
    .map((id) => allTags?.find((t) => t._id === id))
    .filter((tag): tag is Tag => !!tag);

  if (!raw) return <p className='whitespace-pre-wrap'>{report.content}</p>;

  const [kindLabel, kindColor] = atlasKindToNameColor(raw.kind);
  const asn = report.asn ? report.asn.toUpperCase() : "";
  const ongoing = report.isOutageOngoing;

  return (
    <div className='space-y-3'>
      <p className='whitespace-pre-wrap break-words flex flex-wrap items-baseline gap-2'>
        {reportTags.map((tag) => (
          <TagBadge key={tag._id} tag={tag} />
        ))}
        {kindLabel && (
          <span className={`rounded px-1.5 py-0.5 text-xs font-medium text-white ${kindColor}`}>{kindLabel}</span>
        )}
        <span>{report.content}</span>
      </p>

      {raw.kind !== "run_summary" && (
        <dl className='grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-200 pt-3 text-sm dark:border-gray-700'>
          <Fact name='Network'>{raw.networkName || asn || "—"}</Fact>
          <Fact name='ASN'>{asn || "Country-wide"}</Fact>
          <Fact name='Started'>{formatDateTime(report.outageStartedAt ?? report.authoredAt, "Unknown")}</Fact>
          <Fact name='Ended'>{ongoing ? "Ongoing" : formatDateTime(report.outageEndedAt, "Unknown")}</Fact>
          {isAnchor && <Fact name='Probe'>{raw.probeId} ({raw.probeStatus ?? "status unknown"})</Fact>}
          {report.geoScope && <Fact name='Location'>{report.geoScope}</Fact>}
        </dl>
      )}

      {isAnchor && <AffectedTable raw={raw} />}

      {isAnchor && (
        <div className={section}>
          {loading ? (
            <p className='text-sm text-slate-500 dark:text-gray-400'>Loading the last 14 days…</p>
          ) : chart ? (
            <AtlasChart chart={chart} />
          ) : (
            <p className='text-sm text-slate-500 dark:text-gray-400'>The last 14 days were not stored for this alert.</p>
          )}
        </div>
      )}

      {isAnchor && <NameResolution raw={raw} />}
      {!isAnchor && <RunDetail raw={raw} report={report} />}

      <div className={`${section} flex flex-wrap gap-x-4 gap-y-1`}>
        {raw.links ? (
          <>
            <a className='underline' href={raw.links.overview} target='_blank' rel='noreferrer'>Probe overview</a>
            <a className='underline' href={raw.links.wellKnown} target='_blank' rel='noreferrer'>Well-known targets</a>
            <a className='underline' href={raw.links.builtins4} target='_blank' rel='noreferrer'>Built-in IPv4</a>
            <a className='underline' href={raw.links.builtins6} target='_blank' rel='noreferrer'>Built-in IPv6</a>
          </>
        ) : (
          <a className='underline' href={report.url} target='_blank' rel='noreferrer'>
            Open the measurement on RIPE Atlas
          </a>
        )}
      </div>
    </div>
  );
};

export default AtlasEvent;
