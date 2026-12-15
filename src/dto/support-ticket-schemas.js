import Joi from 'joi';

export const supportTicketSchemas = {
  create: Joi.object({
    subject: Joi.string().trim().min(3).max(160).required(),
    message: Joi.string().trim().min(1).max(2000).required(),
    articleId: Joi.string().guid({ version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'] }).allow(null)
  }),
  message: Joi.object({
    message: Joi.string().trim().min(1).max(2000).required()
  }),
  ticketJoin: Joi.object({
    ticketId: Joi.string().guid({ version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'] }).required()
  }),
  socketMessage: Joi.object({
    ticketId: Joi.string().guid({ version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'] }).required(),
    message: Joi.string().trim().min(1).max(2000).required()
  }),
  list: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('all', 'open', 'in_progress', 'resolved', 'closed').default('all'),
    search: Joi.string().trim().max(160).allow('').default(''),
    requesterId: Joi.string().guid({ version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'] }),
    assignedTo: Joi.string().guid({ version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'] }),
    from: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/),
    to: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/)
  }),
  assignment: Joi.object({
    assignedTo: Joi.string().guid({ version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'] }).allow(null).required()
  }),
  contactList: Joi.object({ search: Joi.string().trim().max(160).allow('').default('') }),
  contactConversation: Joi.object({ contactId: Joi.string().guid({ version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'] }).required() }),
  status: Joi.object({
    status: Joi.string().valid('open', 'in_progress', 'resolved', 'closed').required()
  })
};
