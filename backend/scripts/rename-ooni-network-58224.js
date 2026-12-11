'use strict';

// AS58224 is TCI (Iran Telecommunication Company), not MCCI. MCCI is AS197207.
// OONI alerts saved before the fix still say MCCI in their text and network name.
// Run without --apply to see how many alerts would change.

const { MongoClient } = require('mongoose').mongo;

const OLD_NAME = 'MCCI';
const NEW_NAME = 'TCI';
const FILTER = {
  _media: 'ooni',
  guid: /^ooni:58224:/,
  'metadata.rawAPIResponse.networkName': OLD_NAME,
};
const UPDATE = [{
  $set: {
    'metadata.rawAPIResponse.networkName': NEW_NAME,
    content: {
      $replaceAll: { input: '$content', find: `${OLD_NAME} (AS58224)`, replacement: `${NEW_NAME} (AS58224)` },
    },
  },
}];

async function renameNetwork(reports, apply = false, logger = console) {
  const pending = await reports.countDocuments(FILTER);
  if (!apply) {
    logger.log(`${pending} OONI alerts for AS58224 still say ${OLD_NAME}.`);
    return pending;
  }
  const result = await reports.updateMany(FILTER, UPDATE);
  const modified = result.modifiedCount ?? result.nModified ?? 0;
  logger.log(`Renamed ${modified} of ${pending} OONI alerts for AS58224 to ${NEW_NAME}.`);
  return modified;
}

async function run(apply = false) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  const client = new MongoClient(process.env.DATABASE_URL, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
    serverSelectionTimeoutMS: 10000,
  });
  try {
    await client.connect();
    const reports = client.db(process.env.DATABASE_NAME || 'aggie').collection('reports');
    const count = await renameNetwork(reports, apply);
    if (!apply) console.log('Preview only. Run with --apply to update the alerts.');
    return count;
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  require('dotenv').config();
  run(process.argv.includes('--apply')).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { renameNetwork, run, FILTER, UPDATE };
