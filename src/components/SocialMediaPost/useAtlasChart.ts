import { useQuery } from "@tanstack/react-query";

import { getReport } from "../../api/reports";
import type { Report } from "../../api/reports/types";
import type { AtlasChartData } from "./atlasTypes";

// The hourly series lives at metadata.rawAPIResponse.chart. The reports list endpoint
// strips it, so when it's missing the full report is fetched by id. Same as useOoniChart.
export function useAtlasChart(report: Report): {
  chart: AtlasChartData | undefined;
  loading: boolean;
} {
  const read = (r?: Report) =>
    r?.metadata?.rawAPIResponse?.chart as unknown as AtlasChartData | undefined;
  const present = read(report);
  const { data, isLoading } = useQuery(
    ["report", report?._id, "atlas-chart"],
    () => getReport(report?._id),
    { staleTime: 5 * 60 * 1000, enabled: !!report?._id && !present }
  );
  return { chart: present ?? read(data), loading: !present && isLoading };
}
