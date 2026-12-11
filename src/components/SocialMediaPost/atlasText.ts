import type { AtlasRunType } from "./atlasTypes";

export const ATLAS_TYPE_NAMES: Record<AtlasRunType, string> = {
  ping: "Ping",
  dns: "DNS",
  sslcert: "SSL certificate",
  http: "HTTP",
  ntp: "NTP",
};

// Wording for each measurement type that is run by many probes.
export const ATLAS_TYPE_TEXT: Record<AtlasRunType, { target: string; ok: string; bad: string; time: string }> = {
  ping: { target: "Address pinged", ok: "Got a reply", bad: "No reply", time: "Round trip (median)" },
  dns: { target: "Name looked up", ok: "Resolved", bad: "Did not resolve", time: "Fastest answer (median)" },
  sslcert: { target: "Server checked", ok: "Got a certificate", bad: "No certificate", time: "Connection time (median)" },
  http: { target: "Server requested", ok: "Successful response", bad: "No successful response", time: "Response time (median)" },
  ntp: { target: "Time server", ok: "Got a time reply", bad: "No time reply", time: "Round trip (median)" },
};

const CERT_PROBLEMS: Record<string, string> = {
  expired: "Expired",
  not_yet_valid: "Not valid yet",
  name_mismatch: "Wrong name",
  self_signed: "Self-signed",
  untrusted: "Untrusted issuer",
};

const OUTCOMES: Record<string, string> = {
  ok: "Valid certificate",
  invalid_certificate: "Invalid certificate",
  no_connection: "No connection",
  tls_alert: "TLS alert",
  unreadable_certificate: "Unreadable certificate",
  noresponse: "No response",
  timeout: "Timed out",
  error: "Error",
  noanswer: "Empty answer",
  rcode2: "Server failure (SERVFAIL)",
  rcode3: "No such name (NXDOMAIN)",
  rcode5: "Refused",
};

export const certProblemText = (problem: string) => CERT_PROBLEMS[problem] ?? problem;

export const outcomeText = (outcome: string) =>
  OUTCOMES[outcome] ?? (outcome.startsWith("http") ? `HTTP ${outcome.slice(4)}` : outcome);
