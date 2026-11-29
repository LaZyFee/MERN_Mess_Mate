import mongoose, { connect } from 'mongoose';

// NOTE: environment loading lives in app.js (single place, test-aware via
// DOTENV_CONFIG_PATH). Do not call dotenv.config() here — this module must not
// read a developer's real .env during test runs.

// ---------------------------------------------------------------------------
// MongoDB connection
//
// Transactions (withTransaction) need a replica set. But we do NOT need the
// MONGO_REPLICA_SET env var to get one: the driver discovers the topology from
// the SRV/URI itself (Atlas is always a replica set; a local dev server can be
// started as one). Forcing the env var was therefore a hard *deployment* gate,
// not a technical requirement — and calling process.exit(1) inside a serverless
// function kills the frozen Lambda container and takes the whole deployment
// down on a config mistake instead of failing one request.
//
// New behaviour:
//   • MONGO_REPLICA_SET is still supported and still passed to the driver when
//     set (harmless, and required only for a non-discoverable topology).
//   • In production without it we log a clear, actionable warning instead of
//     exiting. If a transaction then fails on a standalone topology, the error
//     is a normal 500 for that request path — the app stays up.
//   • connectDB() is idempotent and safe to call on every serverless invocation:
//     readyState / in-flight promise are checked first.
// ---------------------------------------------------------------------------

if (process.env.NODE_ENV === 'production' && !process.env.MONGO_REPLICA_SET) {
    console.warn(
        '[db] MONGO_REPLICA_SET is not set. Relying on driver topology discovery ' +
        '(MongoDB Atlas always advertises a replica set). Multi-document transactions ' +
        'require a replica set — if this URI points at a standalone server, transaction ' +
        'routes will fail. Set MONGO_REPLICA_SET to the cluster replica set name to be explicit.'
    );
}

const connectionOptions = () => ({
    retryWrites: true,
    w: 'majority',
    readPreference: 'primaryPreferred',
    serverSelectionTimeoutMS: 10000,
    // Keep the pool warm-friendly for serverless: a single frozen container
    // should not hold dozens of sockets open to Atlas.
    maxPoolSize: 10,
    ...(process.env.MONGO_REPLICA_SET ? { replicaSet: process.env.MONGO_REPLICA_SET } : {}),
});

// A single in-flight connect at a time. Concurrent cold-start requests share it
// so we never open N parallel connections.
let pending = null;

const connectDB = async () => {
    // 1 = connected. Tests may pre-open a connection (in-memory server) — reuse it.
    if (mongoose.connection.readyState === 1) {
        return mongoose.connection;
    }
    if (pending) return pending;

    if (!process.env.MONGO_URI) {
        throw new Error('MONGO_URI is not set');
    }

    pending = (async () => {
        try {
            await connect(process.env.MONGO_URI, connectionOptions());
            console.log('MongoDB Connected');
            return mongoose.connection;
        } catch (err) {
            console.error('[db] connection failed:', err.message);
            throw err;
        } finally {
            // Success or failure, allow the next call to retry.
            pending = null;
        }
    })();

    return pending;
};

export default connectDB;
