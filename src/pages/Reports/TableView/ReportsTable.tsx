import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  faDotCircle,
  faEnvelope,
  faEnvelopeOpen,
  faPlus,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";

import type { Report, ReportQueryState } from "../../../api/reports/types";
import { getAlertFilterOptions } from "../../../api/reports";
import { getAllGroups } from "../../../api/groups";
import { useReportMutations } from "../useReportMutations";

import DataTable from "../../../components/DataTable/DataTable";
import type { DataTableSelection } from "../../../components/DataTable/types";
import AggieButton from "../../../components/AggieButton";
import AddReportsToIncidents from "../components/AddReportsToIncident";
import ReportDetail from "../Report/ReportDetail";
import { buildReportColumns } from "./reportColumns";

interface IProps {
  /** Alerts table, or the social media posts table. */
  alerts: boolean;
  data: Report[];
  isLoading?: boolean;
  queryKey: readonly unknown[];
  currentPageId?: string;
  selection?: DataTableSelection<Report>;
  onRowClick?: (report: Report) => void;
  /** Currently selected reports. A row's "add to incident" button acts on the
   * whole selection when the row is part of a selection of 2+. */
  multiSelection?: Report[];
  queryState: ReportQueryState;
  onFilterChange: (values: Partial<ReportQueryState>) => void;
}

// Per-row action buttons. Holds its own "add to incident" modal state so each
// row's modal is independent.
const ReportRowActions = ({
  report,
  queryKey,
  currentPageId,
  multiSelection,
}: {
  report: Report;
  queryKey: readonly unknown[];
  currentPageId?: string;
  multiSelection?: Report[];
}) => {

  const [attachSelection, setAttachSelection] = useState<Report[] | null>(null);
  const { setRead, setIrrelevance } = useReportMutations({ key: queryKey });

  // A selection of 2+ containing this row: the button then behaves like the
  // toolbar's "Add to Incident". Otherwise it stays a single-report add.
  const groupSelection =
    multiSelection &&
    multiSelection.length > 1 &&
    multiSelection.some((i) => i._id === report._id)
      ? multiSelection
      : null;
  const attachLabel = groupSelection
    ? `Add ${groupSelection.length} selected to incident`
    : "Add to incident";

  // Keep icons compact; only loosen at xl where the table has plenty of room.
  const btnSize = "text-[10px] md:text-xs xl:text-sm";
  const btnPadding = "px-1 py-0.5 xl:px-1.5 xl:py-1";

  return (
    <div className='flex items-center justify-end gap-0.5 xl:gap-1'>
      {/* Add-to-incident is conditional, so keep it left-most: the always-present
          buttons below stay pinned right (justify-end) and align across rows. */}
      {!report._group && (
        <AggieButton permission="edit data" permissionResource={{ canEdit: (groupSelection ?? [report]).every((item) => item.canEdit === true) }}
          variant='transparent'
          className={`rounded-lg border border-dashed border-slate-300 ${btnSize}`}
          padding={btnPadding}
          icon={faPlus}
          title={attachLabel}
          aria-label={attachLabel}
          onClick={() => setAttachSelection(groupSelection ?? [report])}
        />
      )}
      <AggieButton permission="edit data" permissionResource={report}
        variant={report.read ? "light:lime" : "light:amber"}
        className={`rounded-lg border border-slate-300 ${btnSize}`}
        padding={btnPadding}
        icon={report.read ? faEnvelopeOpen : faEnvelope}
        title={report.read ? "Mark as unread" : "Mark as read"}
        aria-label={report.read ? "Mark as unread" : "Mark as read"}
        loading={setRead.isLoading}
        disabled={setRead.isLoading}
        onClick={() =>
          setRead.mutate({
            reportIds: [report._id],
            read: !report.read,
            currentPageId,
          })
        }
      />
      <AggieButton permission="edit data" permissionResource={report}
        variant='light:rose'
        className={`rounded-lg border border-slate-300 ${btnSize}`}
        padding={btnPadding}
        icon={faXmark}
        title='Ignore'
        aria-label='Ignore'
        loading={setIrrelevance.isLoading}
        disabled={setIrrelevance.isLoading}
        onClick={() =>
          setIrrelevance.mutate({
            reportIds: [report._id],
            irrelevant: report.irrelevant === "true" ? "maybe" : "true",
            currentPageId,
          })
        }
      />
      <AggieButton permission="edit data" permissionResource={report}
        variant='light:green'
        className={`rounded-lg border border-slate-300 ${btnSize}`}
        padding={btnPadding}
        icon={faDotCircle}
        title='Investigate'
        aria-label='Investigate'
        loading={setIrrelevance.isLoading}
        disabled={setIrrelevance.isLoading}
        onClick={() =>
          setIrrelevance.mutate({
            reportIds: [report._id],
            irrelevant: report.irrelevant === "false" ? "maybe" : "false",
            currentPageId,
          })
        }
      />
      <AddReportsToIncidents
        selection={attachSelection ?? []}
        isOpen={!!attachSelection}
        queryKey={queryKey}
        onClose={() => setAttachSelection(null)}
        addRemove={(removed) =>
          setAttachSelection((current) => {
            const next = current?.filter((i) => i._id !== removed._id) ?? [];
            return next.length ? next : null;
          })
        }
      />
    </div>
  );
};

const ReportsTable = ({
  alerts,
  data,
  isLoading,
  queryKey,
  currentPageId,
  selection,
  onRowClick,
  multiSelection,
  queryState,
  onFilterChange,
}: IProps) => {
  const { data: locationOptions, isLoading: locationsLoading, isError: locationsError } =
    useQuery(["alert-filter-options"], getAlertFilterOptions, { enabled: alerts });
  const { data: groups } = useQuery(["allgroups"], () => getAllGroups());
  const groupOptions =
    groups && Array.isArray(groups)
      ? groups.map((group) => ({
          key: group._id,
          value: group.title,
          data: group,
          searchstring: `${group.title} #${group.idnum}`,
        }))
      : [];
  const columns = buildReportColumns({
    query: queryState,
    onFilterChange: (values) =>
      onFilterChange({ ...values, page: undefined }),
    locationOptions,
    locationsLoading,
    locationsError,
    groupOptions,
    alerts,
  });

  return (
    <DataTable
      data={data}
      isLoading={isLoading}
      getRowKey={(report) => report._id}
      columns={columns}
      selection={selection}
      onRowClick={onRowClick}
      hideExpandBar
      connectedExpanded
      tableClassName='text-xs'
      actionsColWidth={216}
      rowActions={(report) => (
        <ReportRowActions
          report={report}
          queryKey={queryKey}
          currentPageId={currentPageId}
          multiSelection={multiSelection}
        />
      )}
      expandedContent={(report) => (
        <ReportDetail report={report} listQueryKey={queryKey} compact />
      )}
    />
  );
};

export default ReportsTable;
