export type ReportsViewMode = "list" | "table";

// localStorage key that remembers the last list/table choice, per surface.
export const viewStorageKey = (alerts: boolean) =>
  alerts ? "alerts:view" : "mediaposts:view";

// `?view=` wins; otherwise the remembered choice; otherwise the list.
export function getReportsView(
  alerts: boolean,
  urlView: string | null | undefined
): ReportsViewMode {
  if (urlView === "table" || urlView === "list") return urlView;
  try {
    return localStorage.getItem(viewStorageKey(alerts)) === "table"
      ? "table"
      : "list";
  } catch {
    return "list";
  }
}
