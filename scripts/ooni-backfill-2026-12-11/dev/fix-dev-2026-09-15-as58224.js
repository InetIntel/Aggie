// Dev only. The Sep 15 alert for AS58224 listed 9 silent domains; OONI shows 3 (prod has the same 3).
// Run: mongosh "<connection string>/<database>" --file fix-dev-2026-09-15-as58224.js
const triggers = [{"type":"zero_domain_measurements","domain":"valence.community","alertDate":"2026-09-15","windowStart":"2026-09-14T19:30:46.166Z","windowEnd":"2026-09-15T19:30:46.166Z","measurementCount":0},{"type":"zero_domain_measurements","domain":"ebuddy.com","alertDate":"2026-09-15","windowStart":"2026-09-14T19:30:46.166Z","windowEnd":"2026-09-15T19:30:46.166Z","measurementCount":0},{"type":"zero_domain_measurements","domain":"www.minds.com","alertDate":"2026-09-15","windowStart":"2026-09-14T19:30:46.166Z","windowEnd":"2026-09-15T19:30:46.166Z","measurementCount":0}];
const r = db.reports.updateOne(
  { guid: "ooni:58224:domains:2026-09-15" },
  { $set: {
      content: "OONI domain alert for MCCI (AS58224): no measurements were recorded for 3 watched domain(s) for the past 24 hours",
      "metadata.rawAPIResponse.zeroDomains": ["valence.community","ebuddy.com","www.minds.com"],
      "metadata.rawAPIResponse.triggers": triggers
  } }
);
print("matched " + r.matchedCount + ", modified " + r.modifiedCount);
