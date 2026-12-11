import { expect, test } from "@jest/globals";
import { computeFit } from "./DataTable";
import type { DataTableColumn } from "./types";

const col = (id: string, minWidth: number, grow = false): DataTableColumn<{}> => ({
  id,
  header: id,
  minWidth,
  grow,
  cell: () => null,
});

test("columns wider than the card keep their minWidth so the card scrolls", () => {
  const columns = [col("a", 300), col("b", 400, true)];
  const { widths, total } = computeFit(columns, 500, 100);

  expect(widths.get("a")).toBe(300);
  expect(widths.get("b")).toBe(400);
  expect(total).toBe(800);
});

test("with slack, the grow column fills the card", () => {
  const columns = [col("a", 100), col("b", 200, true)];
  // FIT_SAFETY (6px) is kept free so sub-pixel rounding never adds a scrollbar.
  const { widths, total } = computeFit(columns, 1000, 50);

  expect(widths.get("a")).toBe(100);
  expect(widths.get("b")).toBe(1000 - 6 - 50 - 100);
  expect(total).toBe(1000 - 6);
});

test("without a grow column, columns stay at minWidth", () => {
  const { widths, total } = computeFit([col("a", 100)], 1000, 0);

  expect(widths.get("a")).toBe(100);
  expect(total).toBe(100);
});
