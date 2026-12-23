/**
 * Writes and refreshes of model instances that a repository already loaded. Services call these instead of the
 * instance methods (record.update, record.save, ...) so that every database statement still starts in the
 * repository layer. Each method forwards to the instance and returns what the instance method returns.
 */
export class RecordRepository {
  update(record, values, options) {
    return record.update(values, options);
  }
  save(record, options) {
    return record.save(options);
  }
  reload(record, options) {
    return record.reload(options);
  }
  destroy(record, options) {
    return record.destroy(options);
  }
  increment(record, fields, options) {
    return record.increment(fields, options);
  }
  decrement(record, fields, options) {
    return record.decrement(fields, options);
  }
  restore(record, options) {
    return record.restore(options);
  }
}
export const records = new RecordRepository();
