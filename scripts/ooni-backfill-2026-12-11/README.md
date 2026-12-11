# OONI alert backfill (state on Dec 11, 2026)

## Why

OONI alerts stopped saving after Oct 7, 2026. Dev and prod also each missed some days the other one has. After the steps below, dev and prod hold the same OONI alerts from Dec 2025 to Dec 11, 2026. Each alert matches the OONI API for its time window.

## Is this new data or data we already have?

Both:

- Most of it is new. Oct 8 to Nov 22 and Nov 27 to Nov 29 were never saved on either server, because the alerts failed to save.
- Some of it is data one server already has. Prod gets copies of the alerts only dev made, and dev gets copies of the alerts only prod made.
- The charts on alerts up to Oct 7 are also new. Those alerts were made before the chart existed.

## Does this call the OONI API?

No. The files hold all the data. No step calls OONI or any other network service. The OONI data was read once, on Dec 11, with 32 requests in total.

## What each server gets

| Dates | Dev | Prod |
|---|---|---|
| Sep 12 to Sep 14 | new (prod has them) | no change |
| Sep 15, AS58224 | fix: 9 domains to 3, as OONI and prod show | no change |
| Sep 18 | no change | copy of dev's alerts |
| Oct 8 to Nov 22 | new | new, plus copies of dev's Oct 17 (AS58224) and Oct 19 (AS44244) |
| Nov 23 to Nov 26 | no change | copy of dev's alerts |
| Nov 27 to Nov 29 | new | new |
| Nov 30 and Dec 1 | copy of prod's alerts | no change |
| Dec 2 | set to prod's window and domains | no change |
| Dec 3 to Dec 11 | no change | no change (already the same) |

Both networks are included each day: AS44244 (IranCell) and AS58224 (MCCI).

## Before you start

1. Get the connection string and database name from each server's `.env` (`DATABASE_URL`, `DATABASE_NAME`).
2. Do dev first. Check dev. Then do prod.
3. Use the dev files only on dev and the prod files only on prod. The source and tag ids are different.

In the commands below, `<db>` is `"<connection string>/<database name>"`. Run them from this folder.

## Back up first

On each server, back up the `reports` collection before step 1:

```
mongodump --uri <db> --collection reports --out backup-before-ooni
```

## Dev

| Step | Command | Expected output |
|---|---|---|
| 1. Import the missing alerts (106) | `mongoimport --uri <db> --collection reports --file dev/ooni-missing-alerts-dev.json --jsonArray` | `106 document(s) imported successfully. 0 document(s) failed to import.` |
| 2. Set the chart on 10 alerts that prod gets copies of | `mongosh <db> --file dev/apply-chart-patches-dev.js` | 10 lines, each `matched 1, modified 1` |
| 3. Set the Dec 2 alerts to prod's window and domains | `mongosh <db> --file dev/match-dev-2026-12-02.js` | 2 lines, each `matched 1, modified 1` |
| 4. Fix Sep 15 AS58224 | `mongosh <db> --file dev/fix-dev-2026-09-15-as58224.js` | `matched 1, modified 1` |
| 5. Tag OONI alerts that have no tag | `mongosh <db> --file dev/fix-tags-dev.js` | `matched 519, modified 519` |
| 6. Add the chart to alerts up to Oct 7 | `mongosh <db> --file add-old-charts.js` | `charts added 571, skipped 0` |

## Prod

| Step | Command | Expected output |
|---|---|---|
| 1. Import the missing alerts (108) | `mongoimport --uri <db> --collection reports --file prod/ooni-missing-alerts-prod.json --jsonArray` | `108 document(s) imported successfully. 0 document(s) failed to import.` |
| 2. Set the chart on 6 alerts that dev has copies of | `mongosh <db> --file prod/apply-chart-patches-prod.js` | 6 lines, each `matched 1, modified 1` |
| 3. Tag OONI alerts that have no tag | `mongosh <db> --file prod/fix-tags-prod.js` | `matched 549, modified 549` |
| 4. Add the chart to alerts up to Oct 7 | `mongosh <db> --file add-old-charts.js` | `charts added 571, skipped 0` |

Step 6 on dev and step 4 on prod must come after the import.

## Rename AS58224 to TCI

Run on each server after the steps above, from the repo root of branch `user/skadukuntla3/ooni_tci_label`:

```
DATABASE_URL=<connection string> DATABASE_NAME=<database name> node backend/scripts/rename-ooni-network-58224.js
DATABASE_URL=<connection string> DATABASE_NAME=<database name> node backend/scripts/rename-ooni-network-58224.js --apply
```

## Check after the steps

1. Run `db.reports.countDocuments({ _media: "ooni" })`. The result is 701 on both servers (dev 595 + 106, prod 593 + 108).
2. Run `db.reports.countDocuments({ _media: "ooni", "metadata.rawAPIResponse.chart": { $exists: false } })`. The result is 0 on both servers.
3. Open the Alerts page and filter by OONI. Each network has one alert per day from Aug 1, except AS58224 on Aug 18 (no silent domains that day).
4. Open a January alert, an October alert and a Dec 2 alert. Each one shows the chart. The Dec 2 alerts show the same domains on both servers.

## If a step goes wrong

- You can run every step again. `mongoimport` skips alerts that already exist, because `guid` is unique. The scripts set fixed values.
- `add-old-charts.js` never replaces a chart, so a second run prints `charts added 0`.
- To undo all steps, restore the `reports` collection from the backup:

  ```
  mongorestore --uri <db> --nsInclude "<database name>.reports" --drop backup-before-ooni
  ```

  This puts the whole `reports` collection back as it was at the backup. It also removes all reports from other sources (IODA, Cloudflare, social media) saved after the backup. Use it only if a step went wrong.

## Notes

- The counts above are for Dec 11. If a server makes new alerts before you run the steps, the tag counts in step 5 (dev) and step 3 (prod) can be higher. The other counts stay the same.
- From Dec 12 on, each server makes its own alerts. Each server runs its check at a different time of day, so the domain lists can differ a little from then on.
- On Dec 11, AS44244 shows all 50 domains as silent on both servers. This is correct: OONI has no AS44244 measurements after Dec 9 23:00 UTC.
- Copied alerts keep the window, domains and dates of the server that made them.
