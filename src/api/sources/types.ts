import { hasId } from "../common";
import { Credential } from "../credentials/types";
import type { Team } from "../teams/types";

interface SourceEvent {
  datetime: string;
  type: string;
  message: string;
}

export type SourceAccessMode =
  | "public"
  | "restricted"
  | "public_until"
  | "country_restricted";

export interface SourceAccessPolicy {
  mode: SourceAccessMode;
  teams: Team[] | string[];
  cutoffDate?: string | null;
}

export interface Source extends hasId {
  enabled: boolean;
  unreadErrorCount: number;
  // Number of recent events shown in the warnings popup (the last 50). Computed
  // server-side; use this for the warning badge instead of unreadErrorCount,
  // which is an unbounded cumulative tally. Matches the popup's list count.
  distinctErrorCount: number;
  tags?: string[];
  countryCodes?: string[];
  url: string;
  media: string;
  nickname: string;
  credentials: Credential;
  events?: SourceEvent[];
  user: {
    _id: string;
    username: string;
  } | null;
  keywords?: string;
  regex?: string;
  lists?: string;
  // Structured per-media config (sits alongside the legacy keywords/lists/regex).
  asns?: number[];              // IODA: ASN filter
  region?: string;              // IODA: region code filter
  ooniTestName?: string;        // OONI: measurement test
  ooniDomains?: string[];       // OONI: watched domains
  ooniUseAllDomains?: boolean;  // OONI: watch all domains instead of the list
  atlasMeasurements?: AtlasMeasurementRow[]; // RIPE Atlas: the measurements this feed watches
  atlasThresholds?: AtlasThresholds;         // RIPE Atlas: per-feed alert settings
  accessPolicy?: SourceAccessPolicy;
  __v: number;
  lastReportDate?: string;
}

export interface EditableSource extends hasId {
  credentials: string;
  media: string;
  nickname: string;
  url: string;
  keywords?: string;
  lists?: string;
  asns?: number[];
  region?: string;
  ooniTestName?: string;
  ooniDomains?: string[];
  ooniUseAllDomains?: boolean;
  atlasMeasurements?: AtlasMeasurementRow[];
  atlasThresholds?: AtlasThresholds;
  countryCodes?: string[];
  accessPolicy?: SourceAccessPolicy;
}

// One ASN a source has recently produced reports for (read-only summary).
export interface ObservedAsn {
  asn: string;        // "as13335"
  count: number;
  lastSeen?: string;
  geoScope?: string;
}

// RIPE Atlas ----------------------------------------------------------------

// One row of a feed's measurement list. No probeIds means all probes in the
// measurement (summarised per run); probeIds means a one-probe series (an anchor).
export type AtlasMeasurementType = "ping" | "dns" | "sslcert" | "http" | "ntp";

export interface AtlasMeasurementRow {
  label: string;
  measurementId?: number;
  measurementType: AtlasMeasurementType;
  probeIds: number[];
  af?: 4 | 6;
  target?: string;
  family?: string;
}

// Per-feed overrides of the alert thresholds. Every key is optional; the backend
// falls back to its default for anything missing.
export interface AtlasThresholds {
  minAsnProbes?: number;
  minProbes?: number;
  failureRate?: number;
  participationRatio?: number;
  rttFactor?: number;
  rttFloorMs?: number;
  spikeHours?: number;
  spikeWindow?: number;
  baselineDays?: number;
  recoveryHours?: number;
  recoveryRuns?: number;
}

export interface AtlasMeasurementLookup {
  id: number;
  type: string;
  supported: boolean;
  af: number | null;
  target: string | null;
  description: string | null;
  interval: number | null;
  status: string | null;
  isPublic: boolean;
  isOneOff: boolean;
  probesScheduled: number | null;
  needsProbeIds: boolean;
}

export interface AtlasProbeLookup {
  id: number;
  asn: number | null;
  status: string | null;
  isAnchor: boolean;
  countryCode: string | null;
  description: string | null;
}

export interface AtlasRun {
  measurementId: number;
  measurementType: AtlasMeasurementType;
  label: string;
  target: string;
  bucketStart: number; // seconds
  probesReported: number;
  okCount: number;
  // SSL certificate runs: probes that got a certificate with a problem.
  invalidCount?: number;
  successRate: number | null;
  medianRtt: number | null;
}

export interface AtlasSeriesHour {
  hour: string;
  n: number;
  ok: number;
  failed: number;
  rttMedian: number | null;
  rttP95: number | null;
}

export interface AtlasSeriesResponse {
  from: string;
  to: string;
  series: {
    key: string;
    label: string;
    probeId: number;
    hours: AtlasSeriesHour[];
  }[];
  probes: {
    id: number;
    status: string | null;
    statusSince?: number | null;
    asn?: number | null;
    description?: string | null;
  }[];
}
