import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Opt-in routing of reads to the PostgreSQL read replicas (DB_READ_HOSTS).
 *
 * Sequelize's own default would send every SELECT outside a transaction to a replica. Much of this code writes and
 * then reads back without a transaction (e.g. update then findById), and replicas lag, so that default could return
 * stale rows. Here the primary is the default; a heavy report wraps itself in `runOnReadReplica` to move its reads.
 * Writes and anything inside a transaction always use the primary, because Sequelize only routes SELECTs outside a
 * transaction to the read pool.
 */
const storage = new AsyncLocalStorage();

/** Runs `work` so that its non-transactional SELECTs may be served by a read replica. */
export function runOnReadReplica(work) {
  return storage.run({ readReplica: true }, work);
}

/**
 * Query options with `useMaster` resolved: true (primary) unless the caller asked for the replica, either with
 * `{ readReplica: true }` or by running inside `runOnReadReplica`. An explicit `useMaster` wins.
 */
export function replicaRoutingOptions(options = {}) {
  if (options.useMaster !== undefined) return options;
  const { readReplica, ...rest } = options;
  const wantsReplica = readReplica === true || storage.getStore()?.readReplica === true;
  return { ...rest, useMaster: !wantsReplica };
}
