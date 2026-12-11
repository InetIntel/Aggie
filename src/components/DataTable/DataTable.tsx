import { useCallback, useMemo, useState, memo } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faChevronDown } from "@fortawesome/free-solid-svg-icons";

import AggieCheck from "../AggieCheck";
import { useMeasuredWidth } from "../../hooks/useMeasuredWidth";
import type { DataTableColumn, DataTableProps } from "./types";

interface DataTableRowProps<T> {
  row: T;
  rowKey: string;
  striped: boolean;
  isExpanded: boolean;
  columns: DataTableColumn<T>[];
  detailWidth: number;
  totalCols: number;
  showSelect: boolean;
  selection?: DataTableProps<T>["selection"];
  trailingCol: boolean;
  actionsCol: boolean;
  caretInGroup: boolean;
  hasExpandable: boolean;
  hideExpandBar?: boolean;
  connectedExpanded?: boolean;
  rowActions?: DataTableProps<T>["rowActions"];
  expandedContent?: DataTableProps<T>["expandedContent"];
  onRowClick?: DataTableProps<T>["onRowClick"];
  rowClassName?: DataTableProps<T>["rowClassName"];
  toggleRow: (key: string) => void;
}

// One logical row (data row + optional action bar + expanded detail), wrapped in
// `memo`. Expand/collapse is DataTable-internal state, so the parent (and thus the
// `columns`/`rowActions`/etc. prop references) stays stable across a toggle — only
// the toggled row's `isExpanded` flips, so only that row re-renders instead of the
// whole table body re-invoking every `col.cell(row)`.
function DataTableRowInner<T>({
  row,
  rowKey: key,
  striped,
  isExpanded,
  columns,
  detailWidth,
  totalCols,
  showSelect,
  selection,
  trailingCol,
  actionsCol,
  caretInGroup,
  hasExpandable,
  hideExpandBar,
  connectedExpanded,
  rowActions,
  expandedContent,
  onRowClick,
  rowClassName,
  toggleRow,
}: DataTableRowProps<T>) {
  // Opt-in "connected card": the expanded row + its detail share one background
  // and a left accent, with no divider between them.
  const connected = !!connectedExpanded && isExpanded;
  // Clicking anywhere on the data row toggles the inline detail (same as the
  // "View details" button); onRowClick is still forwarded for any future hook.
  const clickable = hasExpandable || !!onRowClick;

  // Each logical row is its own <tbody> so the data row, the action bar, and the
  // expanded detail group together and hover as a unit.
  return (
    <tbody
      className={`group border-b border-slate-200 dark:border-gray-700 transition-colors ${
        connected
          ? "bg-aggie-teal-10 dark:bg-aggie-teal-10/10 shadow-[inset_4px_0_0_0_#14b8a6] dark:shadow-[inset_4px_0_0_0_#2dd4bf]"
          : `${
              striped ? "bg-slate-100 dark:bg-gray-700/40" : ""
            } hover:bg-aggie-teal-10 dark:hover:bg-aggie-teal-10/10`
      } ${rowClassName?.(row) ?? ""}`}
    >
      <tr
        className={clickable ? "cursor-pointer" : undefined}
        onClick={
          clickable
            ? () => {
                if (hasExpandable) toggleRow(key);
                onRowClick?.(row);
              }
            : undefined
        }
      >
        {showSelect && (
          <td
            className='px-2 py-2 align-top'
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={
                selection!.isActive || selection!.isChecked(row)
                  ? ""
                  : "opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
              }
            >
              <AggieCheck
                active={selection!.isChecked(row)}
                onClick={() => selection!.onToggle(row)}
              />
            </div>
          </td>
        )}

        {columns.map((col) => (
          <td
            key={col.id}
            className={`px-2 py-2 align-top overflow-hidden ${col.tdClassName ?? ""}`}
          >
            {col.cell(row)}
          </td>
        ))}

        {trailingCol && (
          <td
            // Pinned to the card's right edge while the columns scroll. Sticky
            // cells need an opaque background, so the row's hover/connected tint
            // is repeated here (dark: teal-10 at 10% over gray-800, made opaque).
            className={`sticky right-0 px-2 py-2 align-top text-right whitespace-nowrap ${
              connected
                ? "bg-aggie-teal-10 dark:bg-[#333e4b]"
                : "bg-white dark:bg-gray-800 group-hover:bg-aggie-teal-10 dark:group-hover:bg-[#333e4b]"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* One pinned group: row actions plus (when the toggle bar
                is hidden) the expand caret, side by side. A block `flex`
                (not `inline-flex`) fills the cell and right-aligns the
                group, so if the buttons are ever wider than the column
                they overflow LEFT and the caret stays pinned at the
                cell's right edge. */}
            <div className='flex items-center justify-end gap-1'>
              {actionsCol && rowActions!(row)}
              {caretInGroup && (
                <button
                  type='button'
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleRow(key);
                  }}
                  aria-expanded={isExpanded}
                  aria-controls={`detail-${key}`}
                  aria-label={isExpanded ? "Hide details" : "View details"}
                  className='inline-flex items-center h-4 text-slate-500 dark:text-gray-400 hover:text-slate-700 dark:hover:text-gray-200 px-1'
                >
                  <FontAwesomeIcon
                    icon={faChevronDown}
                    className={`transition-transform duration-150 ${
                      isExpanded ? "rotate-180" : ""
                    }`}
                  />
                </button>
              )}
            </div>
          </td>
        )}
      </tr>

      {hasExpandable && !hideExpandBar && (
        <tr>
          <td colSpan={totalCols} className='px-2 py-0.5'>

            {/* Full-width bar: the whole band toggles the detail; the
                centered button is just the visible affordance. */}
            <div
              className='flex items-center justify-center cursor-pointer'
              onClick={() => toggleRow(key)}
            >
              <button
                type='button'
                onClick={(e) => {
                  e.stopPropagation();
                  toggleRow(key);
                }}
                aria-expanded={isExpanded}
                aria-controls={`detail-${key}`}
                className='text-blue-700 hover:underline text-xs inline-flex items-center gap-1 font-medium dark:text-blue-300'
              >
                {isExpanded ? "Hide details" : "View details"}
                <FontAwesomeIcon
                  icon={faChevronDown}
                  size='sm'
                  className={`transition-transform duration-150 ${
                    isExpanded ? "rotate-180" : ""
                  }`}
                />
              </button>
            </div>
          </td>
        </tr>
      )}

      {isExpanded && hasExpandable && (
        <tr id={`detail-${key}`}>
          <td
            colSpan={totalCols}
            className={`p-0 text-sm text-slate-700 dark:text-gray-200 ${
              connected
                ? // Keep the shared card background + accent, but mark
                  // the boundary between the row body and its detail.
                  "border-t border-slate-300 dark:border-gray-600"
                : "bg-slate-50 dark:bg-gray-900/40 border-t border-slate-200 dark:border-gray-700"
            }`}
          >
            {/* The cell spans the whole (possibly scrolled) table; pin the
                detail to the visible part of the card so it stays in view. */}
            <div
              className='sticky left-0 px-4 py-2 overflow-x-auto'
              style={{ width: detailWidth || undefined }}
            >
              {expandedContent?.(row)}
            </div>
          </td>
        </tr>
      )}
    </tbody>
  );
}

// `memo` keeps the generic signature via the cast (React.memo widens generics).
const DataTableRow = memo(DataTableRowInner) as typeof DataTableRowInner;

// The checkbox column's on-screen width (w-8 + px-2 both sides).
const SELECT_COL_W = 48;
// Fill a few px short of the measured width so borders and sub-pixel rounding
// never add a needless horizontal scrollbar.
const FIT_SAFETY = 6;

interface FitResult {
  /** Explicit px width for each column id. */
  widths: Map<string, number>;
  /** Sum of all column widths (incl. select/actions): the `<table>` width. */
  total: number;
}

// Every column sits at its `minWidth`. When that leaves slack, the `grow` column
// absorbs it so the row fills the card exactly; when the columns are wider than
// the card, the table keeps its full width and the card scrolls sideways.
export function computeFit<T>(
  columns: DataTableColumn<T>[],
  containerWidth: number,
  reserved: number
): FitResult {
  const widths = new Map<string, number>();
  columns.forEach((c) => widths.set(c.id, c.minWidth ?? 0));
  let total = reserved + columns.reduce((s, c) => s + (c.minWidth ?? 0), 0);

  const growCol = columns.find((c) => c.grow);
  const slack = containerWidth - FIT_SAFETY - total;
  if (growCol && slack > 0) {
    widths.set(growCol.id, (growCol.minWidth ?? 0) + slack);
    total += slack;
  }
  return { widths, total };
}

// Header cells stick to the top of the scrolling card. The bottom divider is an
// inset box-shadow rather than a border: cell borders don't travel with a sticky
// cell, but box-shadows do. Background keeps rows from bleeding through.
const STICKY_TH =
  "sticky top-0 z-10 bg-white dark:bg-gray-800 shadow-[inset_0_-2px_0_0_#94a3b8] dark:shadow-[inset_0_-2px_0_0_#6b7280]";

function DataTable<T>({
  data,
  columns,
  getRowKey,
  isLoading,
  emptyMessage = "No Results Found",
  rowActions,
  actionsColWidth = 96,
  expandedContent,
  onRowClick,
  rowClassName,
  selection,
  hideExpandBar,
  connectedExpanded,
  tableClassName,
}: DataTableProps<T>) {
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  // Stable identity (functional update ⇒ no deps) so the memoized rows below
  // don't re-render just because the callback was recreated.
  const toggleRow = useCallback(
    (key: string) =>
      setExpandedRows((prev) => {
        const next = new Set(prev);
        next.has(key) ? next.delete(key) : next.add(key);
        return next;
      }),
    []
  );

  const hasExpandable = !!expandedContent;
  const showSelect = !!selection && (selection.isActive || !!selection.alwaysShow);
  const actionsCol = !!rowActions;
  // With the toggle bar hidden, a caret marks each expandable row's open/closed
  // state (rows still toggle on row click). The caret shares the single trailing
  // column with the row actions rather than getting its own column.
  const caretInGroup = hasExpandable && !!hideExpandBar;
  // One pinned trailing column holds the row actions and (when the toggle bar is
  // hidden) the caret, side by side.
  const trailingCol = actionsCol || caretInGroup;

  // Measure the card's visible width: the grow column fills it, and the expanded
  // detail is pinned to it (see computeFit).
  const { ref: wrapperRef, width: containerWidth } =
    useMeasuredWidth<HTMLDivElement>();
  // Memoized so the widths Map keeps its identity across expand/collapse.
  const { widths, total } = useMemo(
    () =>
      computeFit(
        columns,
        containerWidth,
        (showSelect ? SELECT_COL_W : 0) + (trailingCol ? actionsColWidth : 0)
      ),
    [columns, containerWidth, showSelect, trailingCol, actionsColWidth]
  );

  const totalCols =
    (showSelect ? 1 : 0) + columns.length + (trailingCol ? 1 : 0);
  const isEmpty = !data || data.length === 0;

  return (
    <div
      ref={wrapperRef}
      // The card is the scroll box in both directions: wide tables scroll
      // sideways here (never the page), and the card is capped to the visible
      // page height below the host's sticky chrome so the header (sticky top-0)
      // stays in view. `--main-view-h` comes from AppRouter, `--dt-sticky-top`
      // from the host page.
      className='border border-slate-300 rounded-lg bg-white dark:bg-gray-800 overflow-auto'
      style={{
        maxHeight:
          "calc(var(--main-view-h, 100svh) - var(--dt-sticky-top, 0px) - 1rem)",
      }}
    >
      <table
        // `table-fixed` + an explicit width: column widths come from `minWidth`
        // (see computeFit), not from content, so cells clip instead of resizing.
        // `minWidth: 100%` fills the card when there is no `grow` column.
        style={{ width: total, minWidth: "100%" }}
        className={`table-fixed text-slate-700 dark:text-gray-300 ${
          tableClassName ?? "text-sm"
        }`}
      >
        <thead>
          <tr>
            {showSelect && (
              <th
                scope='col'
                style={{ width: SELECT_COL_W }}
                className={`px-2 py-2 ${STICKY_TH}`}
              >
                <span className='sr-only'>Select</span>
              </th>
            )}
            {columns.map((col) => (
              <th
                key={col.id}
                scope='col'
                style={{ width: widths.get(col.id) }}
                className={`px-2 py-2 text-left font-semibold whitespace-nowrap overflow-hidden text-ellipsis ${STICKY_TH} ${col.thClassName ?? ""}`}
              >
                <div className='flex min-w-0 items-center gap-1'>
                  {!(col.headerAction && col.headerActionIsLabel) && (
                    <span className='min-w-0 truncate'>{col.header}</span>
                  )}
                  {col.headerAction && (
                    <div className='shrink-0' onClick={(e) => e.stopPropagation()}>
                      {col.headerAction}
                    </div>
                  )}
                </div>
              </th>
            ))}
            {trailingCol && (
              <th
                scope='col'
                style={{ width: actionsColWidth }}
                className={`px-2 py-2 text-right ${STICKY_TH} right-0 z-20`}
              >
                <span className='sr-only'>Actions</span>
              </th>
            )}
          </tr>
        </thead>

        {isEmpty && (
          <tbody>
            <tr>
              <td
                colSpan={totalCols}
                className='px-4 py-12 text-center text-slate-500 dark:text-gray-400 font-medium'
              >
                {isLoading ? "Loading data..." : emptyMessage}
              </td>
            </tr>
          </tbody>
        )}

        {data.map((row) => {
          const key = getRowKey(row);
          return (
            <DataTableRow
              key={key}
              row={row}
              rowKey={key}
              striped={false}
              isExpanded={expandedRows.has(key)}
              columns={columns}
              detailWidth={containerWidth}
              totalCols={totalCols}
              showSelect={showSelect}
              selection={selection}
              trailingCol={trailingCol}
              actionsCol={actionsCol}
              caretInGroup={caretInGroup}
              hasExpandable={hasExpandable}
              hideExpandBar={hideExpandBar}
              connectedExpanded={connectedExpanded}
              rowActions={rowActions}
              expandedContent={expandedContent}
              onRowClick={onRowClick}
              rowClassName={rowClassName}
              toggleRow={toggleRow}
            />
          );
        })}
      </table>
    </div>
  );
}

export default DataTable;
