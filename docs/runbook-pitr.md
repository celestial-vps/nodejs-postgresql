# Runbook: PostgreSQL point-in-time recovery (PITR)

The app's own backup job (`src/services/database-backup-service.js`, `pg_dump` + restore test) gives daily logical
snapshots. It cannot restore to "five minutes before the bad UPDATE". PITR covers that with a physical base backup plus
the continuous WAL archive, using pgBackRest.

Config files: `deploy/postgres/postgresql-pitr.conf` (archiving) and `deploy/postgres/pgbackrest.conf` (repository).

## Targets

| Item | Target | How |
|---|---|---|
| RPO (data loss) | ≤ 1 minute | `archive_timeout = 60`, WAL pushed continuously |
| RTO (time to restore) | ≤ 1 hour for ~100 GB | full + diff restore with `process-max=4`, then WAL replay |
| Retention | 14 days of points in time | `repo1-retention-full=14` (time based) |

Measure the real RTO during the monthly drill and update this table.

## Setup (once per cluster)

1. Install pgBackRest on the database host and every replica host. Same major version everywhere.
2. Copy `pgbackrest.conf` to `/etc/pgbackrest/pgbackrest.conf`. Put the S3 keys and `PGBACKREST_REPO1_CIPHER_PASS` in the
   secret store and expose them as environment variables for the `postgres` user.
3. Include `postgresql-pitr.conf` in `postgresql.conf` and restart PostgreSQL (`wal_level`, `archive_mode` need a restart).
4. Create the stanza and check archiving:
   ```sh
   pgbackrest --stanza=pos stanza-create
   pgbackrest --stanza=pos check        # forces a WAL switch and confirms it reached the repository
   ```
5. Take the first full backup: `pgbackrest --stanza=pos --type=full backup`.

## Schedule

| When | Command |
|---|---|
| Sunday 01:00 | `pgbackrest --stanza=pos --type=full backup` |
| Mon–Sat 01:00 | `pgbackrest --stanza=pos --type=diff backup` |
| Continuous | `archive_command` pushes each WAL segment |
| Every 5 min | alert if `pg_stat_archiver.last_failed_time > last_archived_time` or `last_archived_time` is older than 5 min |

Backups run against a replica when one exists (`backup-standby=y`) so the primary is not loaded at 01:00.

**Encryption keys.** `DATA_ENCRYPTION_KEY` and `DATA_BLIND_INDEX_KEY` (NIK/NPWP) and `MFA_ENCRYPTION_KEY` are not in the
database. Keep their history in the secret store with the same retention as the backups. A restored database is
unreadable without the key that was active at the target time.

## Restore to a point in time

Example: a wrong bulk update ran at 2026-12-27 14:32:10 WIB. Restore to just before it.

1. **Stop writes.** Scale the API and the worker to 0 (or put the site in maintenance). Note the exact time of the bad
   change from `audit_logs` or the app logs, in UTC (WIB − 7 h → `2026-12-27 07:32:10+00`).
2. **Restore into a new data directory**, never over the only copy:
   ```sh
   pgbackrest --stanza=pos --delta \
     --type=time "--target=2026-12-27 07:32:00+00" \
     --target-action=promote \
     --pg1-path=/var/lib/postgresql/restore restore
   ```
   pgBackRest picks the newest backup before the target and writes `recovery.signal` plus `restore_command`.
3. Start PostgreSQL on the restored directory on a spare port and check it reached the target:
   ```sql
   SELECT pg_is_in_recovery();                      -- false after promote
   SELECT max(created_at) FROM sales;               -- must be before the target
   SELECT id FROM schema_migrations ORDER BY applied_at DESC LIMIT 1;
   ```
4. **Choose**: either switch the app to the restored cluster (whole-database rollback), or keep production and copy the
   damaged rows back from the restored cluster (`pg_dump -t` / `INSERT ... SELECT` through `postgres_fdw`). Copying rows
   is usually better when the damage is limited to a few tables, because it keeps the sales made after the incident.
   Immutable tables (journals, audit) refuse updates; a repair script must run with
   `SET LOCAL app.allow_journal_mutation = 'on'` / `app.allow_audit_mutation = 'on'` and be recorded in the incident.
5. If the whole database was rolled back, **rebuild the replicas** from the new primary
   (`pgbackrest --stanza=pos --type=standby restore`, or `pg_basebackup`) and run
   `pgbackrest --stanza=pos stanza-upgrade` only if the major version changed. Take a new full backup immediately:
   the timeline changed.
6. Run the post-restore checks below, then start the worker and the API.

## After a rollback: Kafka, outbox and caches

The database is now at the target time, but Kafka and Redis are not.

- **Outbox.** Events written before the target but not yet published are still in `outbox_events` and will be sent
  again. That is safe: the consumers are idempotent (sale status `waiting`, unique `(source_type, source_id)` on
  journals).
- **Events after the target.** Messages already in Kafka may refer to sales that no longer exist. The journal consumer
  fails them as non-retryable and they land in `pos.order.completed.dlt`. Review the DLT and drop those messages; do not
  replay them blindly.
- **Consumer offsets** stay where they were; nothing to reset.
- **Redis.** Flush the cache keys (sessions can stay) so stale product/stock values are not served:
  `redis-cli --scan --pattern 'cache:*' | xargs redis-cli del`.
- **Payment gateway.** Payments captured after the target exist at the provider but not in the database. Reconcile with
  the provider's settlement report for the window between the target and the restore.

## Checks after any restore

```sql
-- Journals balance (the deferred trigger enforces it, but check after a restore)
SELECT journal_id FROM accounting_journal_lines GROUP BY journal_id HAVING sum(debit) <> sum(credit);
-- No negative stock
SELECT count(*) FROM inventory_balances WHERE on_hand < 0 OR reserved < 0;
-- Outbox backlog that will be re-sent
SELECT count(*) FROM outbox_events WHERE published_at IS NULL AND dead_at IS NULL;
```

Replication lag on the read replicas must be back under 10 s (`SELECT now() - pg_last_xact_replay_timestamp();` on each
replica) before `DB_READ_HOSTS` is pointed at them again.

## Monthly drill

Restore last night's backup to a scratch host with a target 1 hour ago, run the checks above, record the duration as
the measured RTO, and delete the scratch cluster. A backup that has never been restored is not a backup.
