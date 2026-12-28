import { runOnReadReplica } from '../utils/read-replica.js';
import { customerService } from '../services/customer-service.js';
import { customerDto } from '../dto/customer-dto.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { getCustomerRfm } from '../services/customer-analytics-service.js';
// Routes using this view are admin-only (see customer-routes.js).
const ADMIN_VIEW = { includeTaxIdentity: true };

export const listCustomers = asyncHandler(async (request, response, next) => {
  try {
    const result = await customerService.list(request.body, request.user);
    response.json({
      ...result,
      // Cashiers and salesmen also list customers; only administrators receive tax numbers.
      data: result.data.map((customer) => customerDto(customer, { includeTaxIdentity: request.user.role === 'admin' }))
    });
  } catch (error) {
    next(error);
  }
});

export const getCustomerRfmAnalytics = asyncHandler(async (request, response) => {
  response.json(successResponse(await runOnReadReplica(() => getCustomerRfm(request.validatedQuery))));
});

export const getMyCustomerProfile = asyncHandler(async (request, response) => {
  response.json(successResponse(customerDto(
    await customerService.getMyProfile(request.user.id)
  )));
});

export const getMyStoreCreditHistory = asyncHandler(async (request, response) => {
  const history = await customerService.getMyStoreCreditHistory(request.user.id);
  response.json(successResponse({
    balance: history.balance,
    transactions: history.transactions.map((transaction) => ({
      id: transaction.id,
      transactionType: transaction.transactionType,
      amount: transaction.amount,
      balanceAfter: transaction.balanceAfter,
      saleId: transaction.saleId,
      saleReturnId: transaction.saleReturnId,
      createdAt: transaction.createdAt
    }))
  }));
});

export const getMyMarketingPreferences = asyncHandler(async (request, response) => {
  response.json(successResponse(await customerService.getMyMarketingPreferences(request.user.id)));
});

export const updateMyMarketingPreferences = asyncHandler(async (request, response) => {
  response.json(successResponse(await customerService.updateMyMarketingPreferences(
    request.user.id, request.body
  )));
});

export const listMyAddresses = asyncHandler(async (request, response) => {
  response.json(successResponse(await customerService.listMyAddresses(request.user.id)));
});

export const createMyAddress = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await customerService.createMyAddress(request.user.id, request.body)));
});

export const updateMyAddress = asyncHandler(async (request, response) => {
  response.json(successResponse(await customerService.updateMyAddress(request.user.id, request.params.id, request.body)));
});

export const deleteMyAddress = asyncHandler(async (request, response) => {
  response.json(successResponse(await customerService.deleteMyAddress(request.user.id, request.params.id)));
});

export const getMyLoyaltyHistory = asyncHandler(async (request, response) => {
  const history = await customerService.getMyLoyaltyHistory(request.user.id);
  response.json(successResponse({
    balance: history.balance,
    membershipTier: history.membershipTier,
    transactions: history.transactions.map((transaction) => ({
      id: transaction.id,
      transactionType: transaction.transactionType,
      points: transaction.points,
      description: transaction.description,
      saleId: transaction.saleId,
      createdAt: transaction.createdAt
    }))
  }));
});

export const createCustomer = asyncHandler(async (request, response, next) => {
  try {
    const customer = await customerService.create(request.body);
    response.status(201).json(successResponse(customerDto(customer, ADMIN_VIEW)));
  } catch (error) {
    next(error);
  }
});

export const updateCustomer = asyncHandler(async (request, response, next) => {
  try {
    const customer = await customerService.update(request.params.id, request.body);
    response.json(successResponse(customerDto(customer, ADMIN_VIEW)));
  } catch (error) {
    next(error);
  }
});

export const deactivateCustomer = asyncHandler(async (request, response, next) => {
  try {
    const customer = await customerService.deactivate(request.params.id);
    response.json(successResponse(customerDto(customer, ADMIN_VIEW)));
  } catch (error) {
    next(error);
  }
});

export const uploadCustomerImage = asyncHandler(async (request, response) => {
  response.json(successResponse(customerDto(
    await customerService.replaceImage(request.params.id, request.file)
  )));
});

export const removeCustomerImage = asyncHandler(async (request, response) => {
  response.json(successResponse(customerDto(
    await customerService.removeImage(request.params.id)
  )));
});
