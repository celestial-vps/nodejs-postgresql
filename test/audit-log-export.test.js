import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuditLogService } from '../src/services/audit-log-service.js';
import { requestSchemas } from '../src/dto/request-schemas.js';

test('audit export includes the selected final date and paginates results', async () => {
  const calls = [];
  const auditRepository = {
    async findPage(query) {
      calls.push(query);
      return {
        count: 101,
        rows: query.page === 1 ? Array.from({ length: 100 }, (_, id) => ({ id })) : [{ id: 100 }]
      };
    }
  };
  const service = createAuditLogService({ auditRepository });

  const rows = await service.export({ from: '2026-12-01', to: '2026-12-02' });

  assert.equal(rows.length, 101);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].to.toISOString(), '2026-12-03T00:00:00.000Z');
  assert.equal(calls[1].page, 2);
});

test('audit export rejects an unbounded or oversized range before reading logs', async () => {
  const service = createAuditLogService({
    auditRepository: { async findPage() { throw new Error('must not query'); } }
  });

  await assert.rejects(service.export({ from: '2026-01-01' }), (error) =>
    error.code === 'AUDIT_EXPORT_RANGE_REQUIRED'
  );
  assert.ok(requestSchemas.auditLogExport.validate({
    from: '2025-01-01',
    to: '2026-01-02'
  }).error);
});
