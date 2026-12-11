import { useState } from "react";
import { useField } from "formik";
import { faArrowDown, faArrowUp, faXmark } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

import { lookupAtlasMeasurement, lookupAtlasProbe } from "../../../api/sources";
import type {
  AtlasMeasurementLookup,
  AtlasMeasurementRow,
  AtlasMeasurementType,
  AtlasProbeLookup,
} from "../../../api/sources/types";
import { IODA_ROWS, IRAN_ANCHOR_PROBES, anchorRows, builtinRows } from "./atlasPresets";
import { ATLAS_TYPE_NAMES } from "../../../components/SocialMediaPost/atlasText";

// The measurements a feed watches. A row with probe IDs is an hourly series for those
// probes (an anchor); a row without is summarised per run. Changes apply on save.

const input =
  "w-full rounded border border-slate-300 bg-slate-50 px-2 py-1 text-black focus-theme dark:bg-gray-900 dark:text-gray-300";
const smallButton =
  "rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-100 dark:hover:bg-gray-700";

const WELL_KNOWN: AtlasMeasurementRow[] = ["Google", "Facebook", "Wikipedia"].flatMap((name) =>
  ([4, 6] as const).map((af) => ({
    label: `${name} (v${af})`,
    measurementType: "ping" as const,
    probeIds: [],
    af,
    family: "wellknown",
  }))
);

const parseProbes = (text: string) =>
  text
    .split(/[\s,]+/)
    .map(Number)
    .filter((id) => Number.isInteger(id) && id > 0);

type Check = { state: "loading" } | { state: "error"; message: string } | { state: "ok"; info: AtlasMeasurementLookup };

type ProbeCheck = { state: "loading" } | { state: "error"; message: string } | { state: "ok"; info: AtlasProbeLookup };

const checkSummary = (info: AtlasMeasurementLookup) => {
  if (!info.supported) {
    return `Type "${info.type}" is not supported yet (${Object.values(ATLAS_TYPE_NAMES).join(", ")} only).`;
  }
  const every = info.interval ? `every ${Math.round(info.interval / 60)} min` : "one-off";
  return `${info.type} to ${info.target ?? "?"}, ${every}, ${info.status ?? "status unknown"}${
    info.isOneOff ? " (one-off measurements have no runs to follow)" : ""
  }`;
};

const needsProbes = (check: Check | undefined, row: AtlasMeasurementRow) =>
  check?.state === "ok" && check.info.supported && check.info.needsProbeIds && row.probeIds.length === 0;

const probeSummary = (info: AtlasProbeLookup) =>
  [
    `Probe ${info.id}`,
    info.asn ? `AS${info.asn}` : "no AS",
    info.description,
    info.isAnchor ? "anchor" : "not an anchor",
    info.status,
  ]
    .filter(Boolean)
    .join(" · ");

const AtlasMeasurementsField = () => {
  const [field, , helpers] = useField<AtlasMeasurementRow[]>("atlasMeasurements");
  const rows = Array.isArray(field.value) ? field.value : [];
  const [checks, setChecks] = useState<Record<number, Check>>({});
  const [anchorProbe, setAnchorProbe] = useState("");
  const [probeChecks, setProbeChecks] = useState<Record<number, ProbeCheck>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const setRows = (next: AtlasMeasurementRow[]) => helpers.setValue(next);
  const patch = (index: number, change: Partial<AtlasMeasurementRow>) =>
    setRows(rows.map((row, i) => (i === index ? { ...row, ...change } : row)));

  // Asks Atlas about a row's measurement; fills the type, target and (if still blank) the label.
  const check = async (index: number, row: AtlasMeasurementRow, fillLabel = false) => {
    if (!row.measurementId) {
      setChecks((c) => ({ ...c, [index]: undefined as unknown as Check }));
      return;
    }
    setChecks((c) => ({ ...c, [index]: { state: "loading" } }));
    try {
      const info = await lookupAtlasMeasurement(row.measurementId);
      setChecks((c) => ({ ...c, [index]: { state: "ok", info } }));
      patch(index, {
        // Only ping can follow single probes, so other types drop any probe IDs.
        ...(info.supported
          ? {
              measurementType: info.type as AtlasMeasurementType,
              ...(info.type === "ping" ? {} : { probeIds: [] }),
            }
          : {}),
        target: info.target ?? row.target,
        af: (info.af === 4 || info.af === 6 ? info.af : row.af) as 4 | 6 | undefined,
        ...(fillLabel && info.target ? { label: `${info.target} (v${info.af ?? "?"})` } : {}),
      });
    } catch (error: any) {
      const message = error?.response?.data || error?.message || "Could not check this measurement.";
      setChecks((c) => ({ ...c, [index]: { state: "error", message: String(message) } }));
    }
  };

  const addPreset = (preset: AtlasMeasurementRow[], withProbe: boolean) => {
    const probeIds = withProbe ? parseProbes(anchorProbe) : [];
    const existing = new Set(rows.map((r) => `${r.measurementId}:${r.probeIds.join(",")}`));
    const fresh = preset
      .map((row) => ({ ...row, probeIds: withProbe ? probeIds : row.probeIds }))
      .filter((row) => !row.measurementId || !existing.has(`${row.measurementId}:${row.probeIds.join(",")}`));
    const start = rows.length;
    setRows([...rows, ...fresh]);
    // Built-in rows are labelled from what Atlas says the target is.
    fresh.forEach((row, i) => {
      if (row.measurementId && !row.label) void check(start + i, row, true);
    });
  };

  // Asks Atlas about each probe ID typed in the box, so a wrong ID shows up before saving.
  const checkProbes = async () => {
    const ids = parseProbes(anchorProbe);
    setProbeChecks(Object.fromEntries(ids.map((id) => [id, { state: "loading" } as ProbeCheck])));
    await Promise.all(
      ids.map(async (id) => {
        let result: ProbeCheck;
        try {
          result = { state: "ok", info: await lookupAtlasProbe(id) };
        } catch (error: any) {
          result = { state: "error", message: String(error?.response?.data || error?.message || "Could not check this probe.") };
        }
        setProbeChecks((c) => ({ ...c, [id]: result }));
      })
    );
  };

  const addBuiltin = (af: 4 | 6) => addPreset(builtinRows(af, parseProbes(anchorProbe)), false);

  const anchorReady = parseProbes(anchorProbe).length > 0;
  const draftKey = (index: number, name: string) => `${index}:${name}`;

  return (
    <div className='flex flex-col gap-2'>
      <span className='text-slate-600 dark:text-gray-400'>Measurements</span>
      <p className='text-xs text-slate-500 dark:text-gray-400'>
        Each row is a RIPE Atlas measurement. Leave the probe field empty to summarise every probe in the measurement per
        run, or enter probe IDs (for example an anchor) to track those probes hour by hour. Changes apply when you save;
        the feed does not need a restart. Rows without an ID are kept but skipped.
      </p>

      <div className='flex flex-wrap items-end gap-2 rounded border border-slate-200 p-2 dark:border-gray-700'>
        <label className='flex min-w-[10rem] flex-col gap-1 text-xs text-slate-600 dark:text-gray-400'>
          Anchor probe ID (for the presets below)
          <input
            className={input}
            value={anchorProbe}
            onChange={(e) => setAnchorProbe(e.target.value)}
            onBlur={() => void checkProbes()}
            placeholder='e.g. 7648'
            inputMode='numeric'
          />
        </label>
        <button type='button' className={smallButton} disabled={!anchorReady} onClick={() => addBuiltin(4)}>
          Add built-in IPv4
        </button>
        <button type='button' className={smallButton} disabled={!anchorReady} onClick={() => addBuiltin(6)}>
          Add built-in IPv6
        </button>
        <button type='button' className={smallButton} disabled={!anchorReady} onClick={() => addPreset(WELL_KNOWN, true)}>
          Add well-known targets
        </button>
        <button type='button' className={smallButton} onClick={() => addPreset(IODA_ROWS, false)}>
          Add the IODA ping and DNS measurements
        </button>
        <button type='button' className={smallButton} onClick={() => addPreset(anchorRows(IRAN_ANCHOR_PROBES), false)}>
          Add the three Iran anchors
        </button>
      </div>
      {Object.entries(probeChecks).map(([id, result]) => (
        <p
          key={id}
          className={`text-xs ${result.state === "error" ? "text-red-600" : "text-slate-500 dark:text-gray-400"}`}
          role='status'
        >
          {result.state === "loading" && `Checking probe ${id} with RIPE Atlas…`}
          {result.state === "error" && `Probe ${id}: ${result.message}`}
          {result.state === "ok" && probeSummary(result.info)}
        </p>
      ))}

      {rows.length === 0 && <p className='text-sm text-slate-500 dark:text-gray-400'>No measurements yet.</p>}

      {rows.map((row, index) => {
        const result = checks[index];
        const probeText = drafts[draftKey(index, "probes")] ?? row.probeIds.join(", ");
        const idText = drafts[draftKey(index, "id")] ?? (row.measurementId ? String(row.measurementId) : "");
        return (
          <div key={index} className='rounded border border-slate-300 p-2 dark:border-gray-600'>
            <div className='grid grid-cols-2 gap-2 sm:grid-cols-12'>
              <label className='col-span-2 flex flex-col gap-1 text-xs text-slate-600 sm:col-span-4 dark:text-gray-400'>
                Label
                <input
                  className={input}
                  value={row.label}
                  maxLength={80}
                  onChange={(e) => patch(index, { label: e.target.value })}
                  placeholder='e.g. Google (v6)'
                />
              </label>
              <label className='flex flex-col gap-1 text-xs text-slate-600 sm:col-span-3 dark:text-gray-400'>
                Measurement ID
                <input
                  className={input}
                  inputMode='numeric'
                  value={idText}
                  onChange={(e) => setDrafts((d) => ({ ...d, [draftKey(index, "id")]: e.target.value }))}
                  onBlur={() => {
                    const value = Number(idText);
                    const next = { ...row, measurementId: Number.isInteger(value) && value > 0 ? value : undefined };
                    setDrafts((d) => {
                      const { [draftKey(index, "id")]: _drop, ...rest } = d;
                      return rest;
                    });
                    patch(index, { measurementId: next.measurementId });
                    void check(index, next);
                  }}
                />
              </label>
              <label className='flex flex-col gap-1 text-xs text-slate-600 sm:col-span-2 dark:text-gray-400'>
                Type
                <select
                  className={input}
                  value={row.measurementType}
                  onChange={(e) => {
                    const measurementType = e.target.value as AtlasMeasurementType;
                    // Only ping can follow single probes; the others are summarised over all probes.
                    patch(index, { measurementType, ...(measurementType === "ping" ? {} : { probeIds: [] }) });
                  }}
                >
                  {Object.entries(ATLAS_TYPE_NAMES).map(([value, name]) => (
                    <option key={value} value={value}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label className='col-span-2 flex flex-col gap-1 text-xs text-slate-600 sm:col-span-3 dark:text-gray-400'>
                Probe IDs (empty = all probes)
                <input
                  className={input}
                  value={probeText}
                  disabled={row.measurementType !== "ping"}
                  onChange={(e) => setDrafts((d) => ({ ...d, [draftKey(index, "probes")]: e.target.value }))}
                  onBlur={() => {
                    patch(index, { probeIds: parseProbes(probeText) });
                    setDrafts((d) => {
                      const { [draftKey(index, "probes")]: _drop, ...rest } = d;
                      return rest;
                    });
                  }}
                  placeholder='e.g. 7648'
                />
              </label>
            </div>
            <div className='mt-2 flex items-center justify-between gap-2'>
              <p
                className={`text-xs ${
                  result?.state === "error"
                    ? "text-red-600"
                    : (result?.state === "ok" && !result.info.supported) || needsProbes(result, row)
                    ? "text-amber-700"
                    : "text-slate-500 dark:text-gray-400"
                }`}
                role='status'
              >
                {!row.measurementId && "Enter a measurement ID; this row is skipped until you do."}
                {result?.state === "loading" && "Checking with RIPE Atlas…"}
                {result?.state === "error" && result.message}
                {result?.state === "ok" && checkSummary(result.info)}
                {needsProbes(result, row) &&
                  (row.measurementType === "ping"
                    ? " This measurement has no fixed list of probes, so add probe IDs."
                    : " This measurement has no fixed list of up to 500 probes, so it cannot be followed.")}
              </p>
              <div className='flex shrink-0 gap-1'>
                <button
                  type='button'
                  className={smallButton}
                  disabled={index === 0}
                  aria-label='Move up'
                  onClick={() => {
                    const next = [...rows];
                    [next[index - 1], next[index]] = [next[index], next[index - 1]];
                    setRows(next);
                  }}
                >
                  <FontAwesomeIcon icon={faArrowUp} />
                </button>
                <button
                  type='button'
                  className={smallButton}
                  disabled={index === rows.length - 1}
                  aria-label='Move down'
                  onClick={() => {
                    const next = [...rows];
                    [next[index + 1], next[index]] = [next[index], next[index + 1]];
                    setRows(next);
                  }}
                >
                  <FontAwesomeIcon icon={faArrowDown} />
                </button>
                <button
                  type='button'
                  className={smallButton}
                  aria-label='Remove measurement'
                  onClick={() => {
                    setRows(rows.filter((_, i) => i !== index));
                    setChecks({});
                  }}
                >
                  <FontAwesomeIcon icon={faXmark} />
                </button>
              </div>
            </div>
          </div>
        );
      })}

      <div>
        <button
          type='button'
          className={smallButton}
          onClick={() => setRows([...rows, { label: "", measurementType: "ping", probeIds: [] }])}
        >
          Add a measurement
        </button>
      </div>
    </div>
  );
};

export default AtlasMeasurementsField;
