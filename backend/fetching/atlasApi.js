'use strict';

// Small client for the public RIPE Atlas API (no key needed). Tests pass their own
// fetchImpl so they never hit the network.

const { API_BASE_URLS, API_ROUTES } = require('../config/fetching/externalApis');

const BASE = API_BASE_URLS.ATLAS;
const TIMEOUT_MS = 20 * 1000;
const RETRIES = 2;
const PROBE_CACHE_MS = 6 * 60 * 60 * 1000;
const PROBE_CHUNK = 100;
// A measurement with more probes than this can't be followed run by run.
const MAX_PROBES_PER_RUN = 500;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function buildUrl(path, params = {}) {
  const url = new URL(path.replace(/^\//, ''), BASE);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value);
  });
  return url.toString();
}

// Network errors, timeouts and 5xx are retried. Other 4xx fail at once, and a 429 carries
// Retry-After so the caller can wait for the next poll.
const isFinal = (status) => status === 429 || (status < 500 && status !== 408);

async function getJson(url, { fetchImpl = fetch, retries = RETRIES, timeoutMs = TIMEOUT_MS, wait = sleep } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, {
        headers: { accept: 'application/json' },
        signal: controller.signal,
      });
      if (response.ok) return await response.json();

      const error = new Error(`Atlas request failed (${response.status}): ${url}`);
      error.status = response.status;
      const retryAfter = response.headers && response.headers.get && response.headers.get('retry-after');
      if (retryAfter) error.retryAfterSeconds = Number(retryAfter) || undefined;
      if (isFinal(response.status)) throw error;
      lastError = error;
    } catch (error) {
      if (error.status && isFinal(error.status)) throw error;
      lastError = error.name === 'AbortError' ? new Error(`Atlas request timed out: ${url}`) : error;
    } finally {
      clearTimeout(timer);
    }
    if (attempt < retries) await wait(500 * 2 ** attempt);
  }
  throw lastError;
}

async function fetchMeasurementMeta(id, opts = {}) {
  return getJson(buildUrl(`${API_ROUTES.ATLAS.MEASUREMENTS}/${Number(id)}/`), opts);
}

// Results come back as a plain JSON array. probeIds narrows it to some probes.
async function fetchResults(id, { start, stop, probeIds = [] } = {}, opts = {}) {
  const url = buildUrl(`${API_ROUTES.ATLAS.MEASUREMENTS}/${Number(id)}/results/`, {
    start,
    stop,
    format: 'json',
    probe_ids: probeIds.length ? probeIds.join(',') : undefined,
  });
  const payload = await getJson(url, opts);
  return Array.isArray(payload) ? payload : [];
}

function probeInfo(raw) {
  return {
    id: raw.id,
    asn: raw.asn_v4 || raw.asn_v6 || null,
    countryCode: raw.country_code || null,
    status: raw.status ? raw.status.name : null,
    statusSince: raw.status_since || null,
    lastConnected: raw.last_connected || null,
    isAnchor: !!raw.is_anchor,
    description: raw.description || null,
    tags: Array.isArray(raw.tags) ? raw.tags.map((tag) => tag.slug || tag.name).filter(Boolean) : [],
  };
}

// Not cached: the disconnect logic reads the live status and tags.
async function fetchProbe(id, opts = {}) {
  const raw = await getJson(buildUrl(`${API_ROUTES.ATLAS.PROBES}/${Number(id)}/`), opts);
  return probeInfo(raw);
}

const probeCache = new Map(); // id -> { at, info }

// ASN, country and status for a list of probes. ASNs rarely change, so results are cached
// for 6 hours, and so are probes Atlas doesn't know.
async function fetchProbes(ids, opts = {}, now = Date.now()) {
  const wanted = [...new Set(ids.map(Number))];
  const result = new Map();
  const missing = [];
  wanted.forEach((id) => {
    const hit = probeCache.get(id);
    if (hit && now - hit.at < PROBE_CACHE_MS) result.set(id, hit.info);
    else missing.push(id);
  });

  for (let i = 0; i < missing.length; i += PROBE_CHUNK) {
    const chunk = missing.slice(i, i + PROBE_CHUNK);
    const url = buildUrl(API_ROUTES.ATLAS.PROBES + '/', {
      id__in: chunk.join(','),
      page_size: PROBE_CHUNK,
      fields: 'id,asn_v4,asn_v6,country_code,status,status_since,last_connected,is_anchor,description',
    });
    const payload = await getJson(url, opts);
    const found = new Set();
    (payload.results || []).forEach((raw) => {
      const info = probeInfo(raw);
      probeCache.set(info.id, { at: now, info });
      result.set(info.id, info);
      found.add(info.id);
    });
    chunk.filter((id) => !found.has(id)).forEach((id) => {
      const info = { id, asn: null, countryCode: null, status: null };
      probeCache.set(id, { at: now, info });
      result.set(id, info);
    });
  }
  return result;
}

async function fetchAnchors(country, opts = {}) {
  const url = buildUrl(API_ROUTES.ATLAS.ANCHORS + '/', { country, page_size: 100 });
  const payload = await getJson(url, opts);
  return (payload.results || []).map((anchor) => ({
    id: anchor.id,
    probeId: anchor.probe,
    fqdn: anchor.fqdn,
    company: anchor.company,
    city: anchor.city,
    asn: anchor.as_v4 || anchor.as_v6 || null,
    isDisabled: !!anchor.is_disabled,
  }));
}

function clearProbeCache() {
  probeCache.clear();
}

module.exports = {
  buildUrl,
  getJson,
  fetchMeasurementMeta,
  fetchResults,
  fetchProbe,
  fetchProbes,
  fetchAnchors,
  probeInfo,
  clearProbeCache,
  MAX_PROBES_PER_RUN,
};
