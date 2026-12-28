import { sequelize } from '../config/database.js';

/**
 * Data access of database-maintenance-cron.js: audit_logs partition upkeep (migration 194) and outbox retention.
 */
export class DatabaseMaintenanceRepository {
  constructor(db = sequelize) {
    this.db = db;
  }

  select(sql, replacements) {
    return this.db.query(sql, { type: this.db.QueryTypes.SELECT, replacements });
  }

  /** Creates the missing audit_logs partitions for the current and next `months` months; returns how many. */
  async ensureAuditLogPartitions(months) {
    const [{ created }] = await this.select('SELECT ensure_audit_log_partitions(:months) AS created', { months });
    return created;
  }

  /** Rows that fell into audit_logs_default because their month had no partition. */
  async countDefaultAuditLogRows() {
    const [{ rows }] = await this.select('SELECT count(*)::int AS rows FROM audit_logs_default');
    return rows;
  }

  /** Deletes up to `limit` events published more than `days` days ago, oldest first; returns how many. */
  async deletePublishedOutboxBatch(days, limit) {
    const deleted = await this.select(`DELETE FROM outbox_events WHERE id IN (
        SELECT id FROM outbox_events
        WHERE published_at < now() - make_interval(days => :days)
        ORDER BY published_at
        LIMIT :limit
      ) RETURNING id`, { days, limit });
    return deleted.length;
  }
}
