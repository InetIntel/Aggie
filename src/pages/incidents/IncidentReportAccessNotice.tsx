import type { IncidentReportCounts } from "../../api/reports/types";

const IncidentReportAccessNotice = ({ counts }: { counts?: IncidentReportCounts }) => {
  if (!counts || counts.restricted === 0) return null;

  return (
    <p
      role="status"
      title={`${counts.restricted} ${counts.restricted === 1 ? "report" : "reports"} hidden by source permissions.`}
      className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200"
    >
      {counts.visible} {counts.visible === 1 ? "report" : "reports"} accessible
    </p>
  );
};

export default IncidentReportAccessNotice;
