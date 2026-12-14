import ReactTimeAgo from "react-time-ago";
import { useFormatters } from "../../../utils/useFormatters";
import { toDate } from "../../../utils/dateFormat";

const dash = <span className='text-slate-500 dark:text-gray-400'>—</span>;

// "Today" is decided in the user's display timezone.
const useIsToday = () => {
  const { formatDate } = useFormatters();
  return (d: Date) => formatDate(d) === formatDate(new Date());
};

export const ReportDateCell = ({ dateString }: { dateString?: string }) => {
  const { formatDate } = useFormatters();
  const isToday = useIsToday();
  const date = toDate(dateString);
  if (!date) return dash;
  return <>{isToday(date) ? "Today" : formatDate(date)}</>;
};

// Time only, with timezone: "15:46 UTC". When the date is today, a relative
// age comes first: "2h ago (14:20 UTC)".
export const ReportStartTimeCell = ({ dateString }: { dateString?: string }) => {
  const { formatTime, formatTimeZone } = useFormatters();
  const isToday = useIsToday();
  const date = toDate(dateString);
  if (!date) return dash;
  const time = `${formatTime(date)} ${formatTimeZone(date)}`.trim();
  if (!isToday(date)) return <>{time}</>;
  return (
    <>
      <ReactTimeAgo date={date} locale='en-US' timeStyle='twitter' /> ago ({time})
    </>
  );
};
