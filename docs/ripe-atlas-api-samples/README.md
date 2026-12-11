# RIPE Atlas API samples

Real responses from the public RIPE Atlas API (`https://atlas.ripe.net/api/v2/`, no API key), saved on
2026-11-20. They show what the RIPE Atlas source in Aggie reads and what it keeps. Result lists are cut to the
first two or three entries; the real ones hold one entry per probe per run.

Every call is a plain GET and can be repeated with curl. Times are Unix seconds (UTC).

## What Aggie asks Atlas

| File | Request | What Aggie uses from it |
| --- | --- | --- |
| `measurement-builtin-ping-1001.json` | `GET /measurements/1001/` | `type`, `af`, `target`, `interval`, `status.name`. 1001 is the built-in IPv4 ping to k.root-servers.net. `probes_scheduled` is `null`: built-ins have no fixed set of probes. |
| `measurement-ioda-ping-231951518.json` | `GET /measurements/231951518/` | Same fields, plus `start_time`, `spread` and `probes_scheduled` (60) to work out the runs. |
| `measurement-ioda-dns-231956242.json` | `GET /measurements/231956242/` | `query_argument` (`ioda.live.`) and the run schedule. |
| `results-anchor-ping-1001-probe7648.json` | `GET /measurements/1001/results/?start=..&stop=..&format=json&probe_ids=7648` | One ping result per run of that probe. `avg` is the round trip in ms, `rcvd`/`sent` the packets. |
| `results-anchor-failed-ping-1001-probe7648-2026-01-18.json` | same, for 18 Jan 2026 | A failed ping: `rcvd: 0`, `avg: -1`, every packet `"x": "*"`. Never counted in RTT numbers. |
| `results-anchor-spike-2010-probe7648-2026-01-07.json` | same, measurement 2010 (b-root, IPv6), 7 Jan 2026 18:00 UTC | The RTT rise before the shutdown: 262 to 391 ms where the usual is about 72 ms. |
| `results-ioda-ping-231951518.json` | `GET /measurements/231951518/results/?start=..&stop=..` | One result per probe for one run, no probe filter. |
| `results-ioda-dns-231956242.json` | same, measurement 231956242 | One entry per resolver the probe asked. The answer is only inside `abuf`. |
| `dns-answer-decoded.json` | | `abuf` is a base64 DNS packet. Aggie reads the response code and the A/AAAA answers from it. One answered (`198.49.23.144`), one failed (`rcode` 2, SERVFAIL). |
| `probe-7648.json`, `probe-7644.json`, `probe-7786.json`, `probe-7645.json` | `GET /probes/<id>/` | `asn_v4`/`asn_v6` (the AS the alert is filed under), `status.name` (Connected / Disconnected / Abandoned), `is_anchor`, `tags`. 7645 is the old Webdade probe, status Written Off. |
| `probes-list.json` | `GET /probes/?id__in=7648,7644,7786&fields=...` | The same fields for many probes at once, used to put each probe of a run into its AS. |
| `anchors-iran.json` | `GET /anchors/?country=IR` | Anchor list for a country (first three shown). |

## What Aggie keeps

| File | Meaning |
| --- | --- |
| `stored-hourly-rollup-1001-probe7648.json` | Anchor rows are stored as one entry per hour: samples (`n`), failures, and the median, 95th percentile, min and max RTT. The alert rules judge these hours, not single pings. |
| `stored-run-summary-ioda-ping.json` | An all-probe ping run boiled down: probes that replied, failed, median RTT, and the same per AS. |
| `stored-run-summary-ioda-dns.json` | An all-probe DNS run: probes that resolved, resolver outcomes, the answers returned and the most common one. |

## Repeat a call

```
curl 'https://atlas.ripe.net/api/v2/measurements/1001/'
curl 'https://atlas.ripe.net/api/v2/probes/7648/'
curl 'https://atlas.ripe.net/api/v2/measurements/1001/results/?start=1768694400&stop=1768696200&format=json&probe_ids=7648'
```
