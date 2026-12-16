import { Menu } from "@headlessui/react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faChevronDown } from "@fortawesome/free-solid-svg-icons";
import type { AnalyticsRangePreset } from "../../../api/analytics/types";
import { MAX_CUSTOM_RANGE_DAYS } from "../../../api/analytics/types";
import type { AnalyticsWindow } from "../dashboardHelpers";
import DateRangeSelector from "./DateRangeSelector";

type RangeOption = { label: string; value: AnalyticsRangePreset };

// The "Last x days" presets, shown in one dropdown between "Last 24h" and "Custom".
export const dashboardDayRangeOptions: RangeOption[] = [
  { label: "Last 3d", value: "last3d" },
  { label: "Last 7d", value: "last7d" },
  { label: "Last 15d", value: "last15d" },
  { label: "Last 30d", value: "last30d" },
];

const last24hOption: RangeOption = { label: "Last 24h", value: "last24h" };
const customOption: RangeOption = { label: "Custom", value: "custom" };

export const dashboardRangeOptions: RangeOption[] = [
  last24hOption,
  ...dashboardDayRangeOptions,
  customOption,
];

function rangeButtonClass(isActive: boolean) {
  return [
    "inline-flex h-6 items-center rounded px-2 text-[11px] font-bold uppercase tracking-wide transition",
    isActive
      ? "bg-[#1F5F78] text-white dark:bg-sky-600"
      : "bg-[#CDEAF4] text-[#1F5F78] hover:bg-[#b5dfee] dark:bg-sky-900/40 dark:text-sky-200 dark:hover:bg-sky-900/70",
  ].join(" ");
}

interface IProps {
  // The card's time window, from useAnalyticsWindow; may be shared with other cards.
  timeWindow: AnalyticsWindow;
  className?: string;
}

const RangeButton = ({
  option,
  timeWindow,
}: {
  option: RangeOption;
  timeWindow: AnalyticsWindow;
}) => (
  <button
    type='button'
    onClick={() => timeWindow.setRange(option.value)}
    aria-pressed={timeWindow.range === option.value}
    className={rangeButtonClass(timeWindow.range === option.value)}
  >
    {option.label}
  </button>
);

// One button for all "Last x days" presets. It shows the selected preset, or "Last 3d"
// when another range is selected.
const DayRangeMenu = ({ timeWindow }: { timeWindow: AnalyticsWindow }) => {
  const selected = dashboardDayRangeOptions.find(
    (option) => option.value === timeWindow.range
  );
  const shown = selected ?? dashboardDayRangeOptions[0];
  return (
    <Menu as='div' className='relative flex'>
      <Menu.Button
        aria-label={`Last x days: ${shown.label}`}
        className={`${rangeButtonClass(!!selected)} gap-1`}
      >
        {shown.label}
        <FontAwesomeIcon icon={faChevronDown} className='text-[9px]' />
      </Menu.Button>
      <Menu.Items className='absolute right-0 z-20 mt-1 min-w-full rounded border border-slate-200 bg-white py-1 shadow-lg focus:outline-none dark:border-slate-700 dark:bg-slate-800'>
        {dashboardDayRangeOptions.map((option) => (
          <Menu.Item key={option.value}>
            {({ active }) => (
              <button
                type='button'
                onClick={() => timeWindow.setRange(option.value)}
                className={[
                  "block w-full whitespace-nowrap px-3 py-1 text-left text-[11px] font-bold uppercase tracking-wide",
                  option.value === timeWindow.range
                    ? "text-[#1F5F78] dark:text-sky-300"
                    : "text-slate-600 dark:text-slate-300",
                  active ? "bg-[#CDEAF4] dark:bg-sky-900/40" : "",
                ].join(" ")}
              >
                {option.label}
              </button>
            )}
          </Menu.Item>
        ))}
      </Menu.Items>
    </Menu>
  );
};

// A card's range picker, shown in its top-right corner.
const DashboardTimeControls = ({ timeWindow, className = "" }: IProps) => {
  return (
    <div className={`flex flex-wrap items-center justify-end gap-1.5 ${className}`}>
      <div role='group' aria-label='Time range' className='flex items-center gap-1'>
        <RangeButton option={last24hOption} timeWindow={timeWindow} />
        <DayRangeMenu timeWindow={timeWindow} />
        <RangeButton option={customOption} timeWindow={timeWindow} />
      </div>

      {timeWindow.range === "custom" && (
        <DateRangeSelector
          fromDay={timeWindow.customFromDay}
          toDay={timeWindow.customToDay}
          onChange={timeWindow.setCustomRange}
          maxSpanDays={MAX_CUSTOM_RANGE_DAYS}
        />
      )}
    </div>
  );
};

export default DashboardTimeControls;
