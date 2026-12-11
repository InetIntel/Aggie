// dev: gives every OONI alert without a tag the "connectivity test" tag.
// Run: mongosh "<connection string>/<database>" --file fix-tags-dev.js
const r = db.reports.updateMany(
  { _media: "ooni", $or: [{ smtcTags: { $exists: false } }, { smtcTags: { $size: 0 } }] },
  { $set: { smtcTags: [ObjectId("6aa99cff5114085236fb936c")], hasSMTCTags: true } }
);
print("matched " + r.matchedCount + ", modified " + r.modifiedCount);
