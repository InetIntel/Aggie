import { expect, test } from "@jest/globals";
import { buildReportColumns } from "./reportColumns";

const build = (alerts: boolean) =>
  buildReportColumns({
    query: {} as any,
    onFilterChange: () => {},
    locationsLoading: false,
    locationsError: false,
    groupOptions: [],
    alerts,
  });

test("alerts table keeps the alert columns", () => {
  expect(build(true).map((c) => c.id)).toEqual([
    "platform", "status", "date", "source", "incident", "signal", "triage",
  ]);
});

test("social media table has author, content and tags, and no alert-only columns", () => {
  const columns = build(false);
  expect(columns.map((c) => c.id)).toEqual([
    "platform", "author", "content", "date", "status", "triage", "incident", "tags",
  ]);
  // Exactly one column absorbs leftover width: the post content.
  expect(columns.filter((c) => c.grow).map((c) => c.id)).toEqual(["content"]);
});
