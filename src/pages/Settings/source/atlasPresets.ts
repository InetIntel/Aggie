import type { AtlasMeasurementRow } from "../../../api/sources/types";

// Measurements a RIPE Atlas feed starts from. The IDs were checked against the Atlas API:
// the built-in root-server pings that are still running. There is no 1014, 2003 or 2014,
// and the RIPE host pings (1002, 1003, 1007, 2002, 2007) are stopped.

// Probe IDs of the Iran anchors we follow: Sepehr-DataCenter (AS204203), Atrin (AS39650)
// and Webdade (AS49556). 7645 is also Webdade but Atlas lists it as written off.
export const IRAN_ANCHOR_PROBES = [7644, 7648, 7786];

const ROOTS_V4: Array<[number, string]> = [
  [1001, "k"], [1004, "f"], [1005, "i"], [1006, "m"], [1008, "l"], [1009, "a"],
  [1010, "b"], [1011, "c"], [1012, "d"], [1013, "e"], [1015, "h"], [1016, "j"],
];
const ROOTS_V6: Array<[number, string]> = [
  [2001, "k"], [2004, "f"], [2005, "i"], [2006, "m"], [2008, "l"], [2009, "a"],
  [2010, "b"], [2011, "c"], [2012, "d"], [2013, "e"], [2015, "h"], [2016, "j"],
];

export const builtinRows = (af: 4 | 6, probeIds: number[]): AtlasMeasurementRow[] =>
  (af === 4 ? ROOTS_V4 : ROOTS_V6).map(([measurementId, root]) => ({
    label: `${root}.root-servers.net (v${af})`,
    measurementId,
    measurementType: "ping",
    probeIds,
    af,
    target: `${root}.root-servers.net`,
    family: `builtin${af}`,
  }));

export const IODA_ROWS: AtlasMeasurementRow[] = [
  { label: "IODA API ping", measurementId: 231951518, measurementType: "ping", probeIds: [] },
  { label: "IODA DNS lookup", measurementId: 231956242, measurementType: "dns", probeIds: [] },
];

export const anchorRows = (probeIds: number[]): AtlasMeasurementRow[] => [
  ...builtinRows(4, probeIds),
  ...builtinRows(6, probeIds),
];

// What a new feed starts with: Zach's two measurements and all three Iran anchors.
export const DEFAULT_ATLAS_ROWS: AtlasMeasurementRow[] = [...IODA_ROWS, ...anchorRows(IRAN_ANCHOR_PROBES)];
