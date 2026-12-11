// Local development database without Docker: a single-node in-memory MongoDB replica set
// (transactions need a replica set). Data is lost when the process stops.
//   npm run db:memory
//   MONGODB_URI=mongodb://127.0.0.1:27117/?replicaSet=rs0&directConnection=true
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const port = Number(process.env.DEV_MONGO_PORT ?? 27117);
const replSet = await MongoMemoryReplSet.create({
  replSet: { name: 'rs0', count: 1, storageEngine: 'wiredTiger' },
  instanceOpts: [{ port, launchTimeout: 60_000 }],
});
console.log(`MongoDB (in-memory replica set) ready: mongodb://127.0.0.1:${port}/?replicaSet=rs0&directConnection=true`);

const stop = async () => {
  await replSet.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
