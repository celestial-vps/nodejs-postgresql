import { runOnReadReplica } from '../utils/read-replica.js';
import { getReport } from '../services/report-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
export {
  equipmentReport, profitLossReport, purchasesReport, rawMaterialsReport, salesReport
} from './erp-controller.js';

export const daily = asyncHandler(async (request, response) => {
  response.json(successResponse(await runOnReadReplica(() => getReport({
    period: 'daily',
    date: request.validatedQuery.date,
    branchIds: request.branchIds
  }))));
});

export const monthly = asyncHandler(async (request, response) => {
  response.json(successResponse(await runOnReadReplica(() => getReport({
    period: 'monthly',
    date: `${request.validatedQuery.month}-01`,
    branchIds: request.branchIds
  }))));
});
