// What the RIPE Atlas channel stores on an alert at metadata.rawAPIResponse.

// Hourly RTT per series, stored once when the alert is raised so viewing it never
// calls Atlas. Points are [hourMs, medianRttMs | null, failedPercent].
export interface AtlasChartData {
  fromMs: number;
  toMs: number;
  alertStartMs: number | null;
  alertEndMs: number | null;
  disconnectedFromMs: number | null;
  fetchedAt?: string;
  series: {
    key: string;
    label: string;
    points: [number, number | null, number][];
  }[];
}

export interface AtlasAffectedSeries {
  key: string;
  label: string;
  target: string | null;
  af: number | null;
  baseline: number | null;
  peak: number | null;
  factor: number | null;
  failedShare: number | null;
}

export type AtlasKind =
  | "rtt_spike"
  | "disconnect"
  | "no_results"
  | "high_failure"
  | "low_participation"
  | "run_summary";

export interface AtlasRaw {
  kind: AtlasKind;
  mode?: "anchor";
  entityLevel?: "AS" | "Country";
  probeId?: number;
  probeStatus?: string | null;
  networkName?: string | null;
  asn?: number;
  label?: string;
  sourceId?: string;
  target?: string;
  measurementId?: number;
  measurementType?: "ping" | "dns";
  reasons?: { kind: string; [key: string]: unknown }[];
  affected?: AtlasAffectedSeries[];
  links?: { overview: string; wellKnown: string; builtins4: string; builtins6: string };
  dns?: {
    probeTags: { resolvesA: boolean; resolvesAAAA: boolean; ipv4Works: boolean; ipv6Works: boolean };
    measurement: { measurementId: number; bucketStart: number; probesInAs: number; resolved: number } | null;
  };
  chart?: AtlasChartData;
  bucketStart?: number;
  bucketEnd?: number;
  interval?: number;
  measurementStatus?: string | null;
  summary?: {
    probesReported: number;
    okCount: number;
    failCount: number;
    successRate: number | null;
    medianRtt: number | null;
    asns: { asn: number | null; reported: number; ok: number }[];
    failedProbes: { probeId: number; asn: number | null }[];
    resolverOutcomes?: Record<string, number>;
    answers?: { address: string; count: number }[];
    expectedAnswer?: string | null;
    differentAnswers?: { address: string; count: number }[];
  };
}
