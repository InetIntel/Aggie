import type React from "react";

export interface DataTableColumn<T> {
  id: string;
  /** Header label. */
  header: React.ReactNode;
  /** Optional interactive controls for sorting or filtering a column. */
  headerAction?: React.ReactNode;
  /** The headerAction renders the header text itself (as its trigger); skip the plain label. */
  headerActionIsLabel?: boolean;
  cell: (row: T) => React.ReactNode;
  /**
   * The column's width in px, applied as the `<th>` width. Columns never shrink
   * below it: when they don't fit, the table card scrolls sideways. The `grow`
   * column absorbs any leftover so the table fills the card exactly.
   */
  minWidth?: number;
  /**
   * Mark the one column that should absorb leftover width so the row fills the
   * table exactly (others stay at `minWidth`). Without a `grow` column a narrow
   * set would leave empty space on the right. One per table (the flexible column,
   * e.g. the incident title).
   */
  grow?: boolean;
  /** Extra classes on the `<th>` (alignment, etc.). */
  thClassName?: string;
  /** Extra classes on the `<td>`. */
  tdClassName?: string;
}

export interface DataTableSelection<T> {
  isActive: boolean;
  isChecked: (row: T) => boolean;
  onToggle: (row: T) => void;
  /**
   * Keep the checkbox column visible even when `isActive` is false. Idle
   * checkboxes reveal on row hover (or when the row is checked); clicking one is
   * what flips selection on. Mirrors the list view's hover checkbox. Defaults to
   * off (column only appears once selection is active).
   */
  alwaysShow?: boolean;
}

export interface DataTableProps<T> {
  data: T[];
  columns: DataTableColumn<T>[];
  getRowKey: (row: T) => string;
  isLoading?: boolean;
  emptyMessage?: React.ReactNode;
  /**
   * Per-row actions, rendered in a single pinned trailing column together with
   * the expand caret (when `hideExpandBar` is set). Always visible.
   */
  rowActions?: (row: T) => React.ReactNode;
  /**
   * Width (px) of the pinned actions/caret column. Sized to fit the widest action
   * set plus the caret. The column is pinned to the card's right edge while the
   * other columns scroll. Defaults to 96.
   */
  actionsColWidth?: number;
  /** Detail rendered in the expanded row. Rows are expandable only when set. */
  expandedContent?: (row: T) => React.ReactNode;
  onRowClick?: (row: T) => void;
  rowClassName?: (row: T) => string;
  /** Optional leading checkbox column for multi-select. */
  selection?: DataTableSelection<T>;
  /**
   * Hide the centered "View details / Hide details" toggle bar under each row.
   * Rows still expand/collapse on row click; a far-right caret cell indicates
   * (and toggles) each expandable row's open/closed state instead. Defaults to
   * showing the bar.
   */
  hideExpandBar?: boolean;
  /**
   * When true, an expanded row and its detail panel render as a single
   * "connected" card: a shared background + left accent border spanning both,
   * with the divider between them removed. Opt-in so tables that already style
   * their expanded row (e.g. alerts) are unaffected. Defaults to off.
   */
  connectedExpanded?: boolean;
  /**
   * Extra classes on the `<table>`, e.g. a smaller base text size (`text-xs`).
   * Defaults to `text-sm`.
   */
  tableClassName?: string;
}
