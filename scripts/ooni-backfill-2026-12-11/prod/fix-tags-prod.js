// prod: gives every OONI alert without a tag the "connectivity test" tag.
// Run: mongosh "<connection string>/<database>" --file fix-tags-prod.js
const r = db.reports.updateMany(
  { _media: "ooni", $or: [{ smtcTags: { $exists: false } }, { smtcTags: { $size: 0 } }] },
  { $set: { smtcTags: [ObjectId("6aa95ae7b4f22d8bc4e447d1")], hasSMTCTags: true } }
);
print("matched " + r.matchedCount + ", modified " + r.modifiedCount);
