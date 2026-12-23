import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { AccountingConsolidationRepository } from '../repositories/accounting-consolidation-repository.js';
import { transactions } from '../repositories/transaction-manager.js';
const sqlRepository = new AccountingConsolidationRepository();

export const accountingConsolidationService = {
  async listEntities() {
    const entities = await sqlRepository.listEntitiesLegalEntities();
    if (!entities.length) return [];
    const branches = await sqlRepository.listEntitiesStoreBranches({ ids: entities.map((item) => item.id) });
    return entities.map((entity) => ({ ...entity, branches: branches.filter((branch) => branch.legalEntityId === entity.id) }));
  },
  async saveEntity(input, actorId, entityId = null) {
    return transactions.run(async (transaction) => {
      const branchIds = [...new Set(input.branchIds)];
      const values = { code: input.code, name: input.name, taxId: input.taxId || null,
        currency: input.functionalCurrency || 'IDR' };
      if (branchIds.length) {
        const rows = await sqlRepository.statementStoreBranches({ ids: branchIds }, transaction);
        if (rows.length !== branchIds.length) throw new AppError(400, 'CONSOLIDATION_BRANCH_INVALID', 'Cabang tidak ditemukan atau nonaktif');
        const conflicts = await sqlRepository.statementStoreBranches2({ ids: branchIds, entityId }, transaction);
        if (conflicts.length) throw new AppError(409, 'CONSOLIDATION_BRANCH_ASSIGNED', `Cabang ${conflicts[0].code} sudah masuk entitas lain`);
      }
      let entity;
      if (entityId) {
        const [row] = await sqlRepository.statementUpdateLegalEntities({ ...values, id: entityId }, transaction);
        if (!row) throw new AppError(404, 'LEGAL_ENTITY_NOT_FOUND', 'Entitas hukum tidak ditemukan');
        entity = row;
        await sqlRepository.statementUpdateStoreBranches({ id: entityId }, transaction);
      } else {
        const [row] = await sqlRepository.statementInsertLegalEntities({ ...values, id: randomUUID(), actorId }, transaction);
        entity = row;
      }
      if (branchIds.length) await sqlRepository.statementUpdateStoreBranches2({ entityId: entity.id, branchIds }, transaction);
      return entity;
    });
  },
  async trialBalance({ entityId, from, to }) {
    const [entity] = await sqlRepository.trialBalanceLegalEntities({ entityId });
    if (!entity) throw new AppError(404, 'LEGAL_ENTITY_NOT_FOUND', 'Entitas hukum tidak ditemukan atau nonaktif');
    const rows = await sqlRepository.trialBalanceAccountingJournalLines({ entityId, from, to });
    const eliminations = await sqlRepository.trialBalanceAccountingIntercompanyEliminations({ entityId, from, to });
    const merged = new Map(rows.map((row) => [row.accountId, { ...row, debit: Number(row.debit), credit: Number(row.credit), balance: Number(row.balance) }]));
    for (const row of eliminations) {
      const current = merged.get(row.accountId) ?? { ...row, debit: 0, credit: 0, balance: 0 };
      current.debit += Number(row.debit); current.credit += Number(row.credit); current.balance += Number(row.balance);
      merged.set(row.accountId, current);
    }
    const consolidatedRows = [...merged.values()].map((row) => ({ ...row, debit: row.debit.toFixed(2), credit: row.credit.toFixed(2), balance: row.balance.toFixed(2) }));
    const branches = await sqlRepository.statementStoreBranches3({ entityId });
    const totalDebit = consolidatedRows.reduce((sum, row) => sum + Number(row.debit), 0);
    const totalCredit = consolidatedRows.reduce((sum, row) => sum + Number(row.credit), 0);
    return { entity, from, to, branches, rows: consolidatedRows, totalDebit: totalDebit.toFixed(2), totalCredit: totalCredit.toFixed(2), balanced: Math.abs(totalDebit-totalCredit) < 0.01 };
  },
  async listEliminations(entityId) {
    return sqlRepository.listEliminations({ entityId });
  },
  async createElimination(input,userId) {
    const entities=await sqlRepository.createEliminationLegalEntities({ids:[input.entityId,input.counterpartyEntityId]});
    if(entities.length!==2) throw new AppError(400,'ELIMINATION_ENTITY_INVALID','Entitas atau pihak lawan tidak aktif');
    const accounts=await sqlRepository.createEliminationAccountingAccounts({ids:[input.debitAccountId,input.creditAccountId]});
    if(accounts.length!==2) throw new AppError(400,'ELIMINATION_ACCOUNT_INVALID','Akun eliminasi tidak aktif atau sama');
    const [row]=await sqlRepository.createEliminationInsertAccountingIntercompanyEliminations({id:randomUUID(),...input,userId});
    return row;
  }
};
