import axios from "axios";
import {
  AtlasMeasurementLookup,
  AtlasProbeLookup,
  AtlasRun,
  AtlasSeriesResponse,
  ObservedAsn,
  Source,
} from "./types";

export const getSources = async () => {
  const { data } = await axios.get<Source[] | undefined>("/api/source");
  return data;
};

// Read-only summary of the ASNs a source has recently produced reports for.
export const getObservedAsns = async (id: string | undefined) => {
  if (!id) return [] as ObservedAsn[];
  const { data } = await axios.get<ObservedAsn[]>(
    "/api/source/" + id + "/observed-asns"
  );
  return data;
};

export const getSource = async (id: string | undefined) => {
  if (id) {
    const { data } = await axios.get<Source | undefined>("/api/source/" + id);
    return data;
  }
};

export const newSource = async (sourceData: any) => {
  const { data } = await axios.post("/api/source", sourceData);
  return data;
};

export const editSource = async (sourceData: any) => {
  const { data } = await axios.put("/api/source/" + sourceData._id, sourceData);
  return data;
};

export const deleteSource = async (source: Source) => {
  const { data } = await axios.delete("/api/source/" + source._id);
  return data;
};

// RIPE Atlas: check a measurement ID on Atlas before it is saved in a feed.
export const lookupAtlasMeasurement = async (id: number) => {
  const { data } = await axios.get<AtlasMeasurementLookup>(
    "/api/source/atlas/measurement/" + id
  );
  return data;
};

// RIPE Atlas: check a probe ID (an anchor, for example) before it is saved in a feed.
export const lookupAtlasProbe = async (id: number) => {
  const { data } = await axios.get<AtlasProbeLookup>("/api/source/atlas/probe/" + id);
  return data;
};

// RIPE Atlas: recent runs of a feed's all-probe measurements.
export const getAtlasRuns = async (id: string, measurementId?: number) => {
  const { data } = await axios.get<AtlasRun[]>("/api/source/" + id + "/atlas-runs", {
    params: { measurementId, limit: 48 },
  });
  return data;
};

// RIPE Atlas: hourly series and probe status for a feed's anchor rows.
export const getAtlasSeries = async (id: string, days = 7) => {
  const { data } = await axios.get<AtlasSeriesResponse>(
    "/api/source/" + id + "/atlas-series",
    { params: { days } }
  );
  return data;
};
