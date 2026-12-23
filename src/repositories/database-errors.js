import { UniqueConstraintError, ValidationError } from 'sequelize';
/** Classification of database errors, so the HTTP layer can map them without knowing Sequelize. */
export const isUniqueConstraintError = (error) => error instanceof UniqueConstraintError;
export const isDatabaseValidationError = (error) => error instanceof ValidationError;
