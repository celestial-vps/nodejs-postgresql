import { AppError } from '../utils/errors.js';
import { requestSchemas } from '../dto/request-schemas.js';

export const validate = (schema, source = 'body') => (request, response, next) => {
  const result = schema.validate(request[source], { abortEarly: false, convert: true });
  if (result.error) {
    return next(new AppError(400, 'VALIDATION_ERROR', result.error.details.map((detail) => `${detail.path.join('.')}: ${detail.message}`).join('; ')));
  }
  if (source === 'query') request.validatedQuery = result.value;
  else request[source] = result.value;
  return next();
};

export const validateQuery = (schema) => validate(schema, 'query');

export const validateHeader = (schema, headerName, requestProperty = headerName) => (request, response, next) => {
  const result = schema.validate(request.get(headerName), { abortEarly: false, convert: true });
  if (result.error) {
    return next(new AppError(400, 'VALIDATION_ERROR', result.error.details.map((detail) => `${headerName}: ${detail.message}`).join('; ')));
  }
  request.validatedHeaders ??= {};
  request.validatedHeaders[requestProperty] = result.value;
  return next();
};

export const validateUuidParam = (request, response, next) => {
  const result = requestSchemas.uuidParam.validate(request.params.id ?? request.params.roleId);
  if (result.error) {
    return next(new AppError(400, 'INVALID_ID', 'id must be a UUID'));
  }
  return next();
};
