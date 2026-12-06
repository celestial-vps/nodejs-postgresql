import { listMessages } from '../services/chat-service.js';
import { asyncHandler } from '../utils/async-handler.js';

export const history = asyncHandler(async (request, response) => {
  const messages = await listMessages({
    ...request.validatedQuery,
    before: request.validatedQuery.before?.toISOString()
  });
  response.json({ data: messages.reverse() });
});
