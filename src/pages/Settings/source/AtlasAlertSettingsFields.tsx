import { useField } from "formik";

import type { AtlasThresholds } from "../../../api/sources/types";

// The numbers behind an Atlas alert. An empty field uses the default, which mirrors
// DEFAULT_THRESHOLDS in backend/fetching/atlasAlerts.js. Starting values, not confirmed
// by the team.
interface Setting {
  key: keyof AtlasThresholds;
  label: string;
  hint: string;
  fallback: number;
  step?: string;
}

const SETTINGS: Setting[] = [
  {
    key: "minAsnProbes",
    label: "Probes a network needs for its own alert",
    hint: "Networks with fewer probes are counted in the country-wide alert. Lower it to alert on smaller networks.",
    fallback: 3,
  },
  { key: "minProbes", label: "Probes needed for a failure rate to count", hint: "Fewer reporting probes and a failure rate is not trusted.", fallback: 5 },
  { key: "failureRate", label: "Failure share that raises an alert", hint: "0.5 means half of the probes (or pings) failing.", fallback: 0.5, step: "0.05" },
  { key: "participationRatio", label: "Low participation share", hint: "Alert when fewer than this share of the usual probes report.", fallback: 0.5, step: "0.05" },
  { key: "rttFactor", label: "RTT factor over the usual", hint: "Round trip time must be this many times the usual.", fallback: 3, step: "0.5" },
  { key: "rttFloorMs", label: "RTT minimum rise (ms)", hint: "...and also this many ms above the usual, so a 1 ms path doubling is ignored.", fallback: 100 },
  { key: "spikeHours", label: "Hours that must be abnormal", hint: "Out of the last 3 hours.", fallback: 2 },
  { key: "baselineDays", label: "Days that make up the usual", hint: "History used for each target's usual RTT.", fallback: 7 },
  { key: "recoveryHours", label: "Normal hours before an anchor alert closes", hint: "An anchor alert closes after this many hours back to normal.", fallback: 2 },
  { key: "recoveryRuns", label: "Normal runs before an all-probe alert closes", hint: "An alert from an all-probe measurement closes after this many normal runs in a row.", fallback: 2 },
];

const input =
  "w-full rounded border border-slate-300 bg-slate-50 px-2 py-1 text-black focus-theme dark:bg-gray-900 dark:text-gray-300";

const AtlasAlertSettingsFields = () => {
  const [field, , helpers] = useField<AtlasThresholds | undefined>("atlasThresholds");
  const values = field.value ?? {};
  const customised = Object.values(values).some((v) => v !== undefined && v !== null && String(v) !== "");

  const change = (key: keyof AtlasThresholds, raw: string) => {
    const next: Record<string, unknown> = { ...values };
    if (raw === "") delete next[key];
    else next[key] = raw; // converted to a number on submit
    helpers.setValue(next as AtlasThresholds);
  };

  return (
    <details className='rounded border border-slate-300 p-2 dark:border-gray-600' open={customised}>
      <summary className='cursor-pointer text-slate-600 dark:text-gray-400'>
        Alert settings {customised ? "(customised)" : "(defaults)"}
      </summary>
      <p className='mt-2 text-xs text-slate-500 dark:text-gray-400'>
        These are starting values and can be changed per feed. Empty fields use the default shown.
      </p>
      <div className='mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2'>
        {SETTINGS.map((setting) => (
          <label key={setting.key} className='flex flex-col gap-1 text-sm text-slate-600 dark:text-gray-400'>
            {setting.label}
            <input
              className={input}
              type='number'
              step={setting.step ?? "1"}
              min={0}
              value={values[setting.key] === undefined ? "" : String(values[setting.key])}
              placeholder={`Default ${setting.fallback}`}
              onChange={(e) => change(setting.key, e.target.value)}
            />
            <span className='text-xs text-slate-500 dark:text-gray-400'>{setting.hint}</span>
          </label>
        ))}
      </div>
      {customised && (
        <button
          type='button'
          className='mt-2 text-xs underline'
          onClick={() => helpers.setValue({} as AtlasThresholds)}
        >
          Reset to defaults
        </button>
      )}
    </details>
  );
};

export default AtlasAlertSettingsFields;
