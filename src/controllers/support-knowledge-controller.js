import {
  createSupportArticle,
  deleteSupportArticle,
  getSupportArticle,
  listSupportArticles,
  listSupportCategories,
  updateSupportArticle
} from '../services/support-knowledge-service.js';
import { asyncHandler } from '../utils/async-handler.js';

export const listArticles = asyncHandler(async (request, response) => {
  const result = await listSupportArticles(request.user, request.validatedQuery);
  response.json({
    data: result.data,
    pagination: { page: request.validatedQuery.page, limit: request.validatedQuery.limit, total: result.total }
  });
});

export const listCategories = asyncHandler(async (request, response) => {
  response.json({ data: await listSupportCategories(request.user) });
});

export const getArticle = asyncHandler(async (request, response) => {
  response.json({ data: await getSupportArticle(request.user, request.params.id) });
});

export const createArticle = asyncHandler(async (request, response) => {
  response.status(201).json({ data: await createSupportArticle(request.user, request.body) });
});

export const updateArticle = asyncHandler(async (request, response) => {
  response.json({ data: await updateSupportArticle(request.params.id, request.body) });
});

export const deleteArticle = asyncHandler(async (request, response) => {
  await deleteSupportArticle(request.params.id);
  response.status(204).end();
});
