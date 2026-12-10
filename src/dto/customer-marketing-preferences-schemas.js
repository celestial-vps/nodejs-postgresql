import Joi from 'joi';

export const customerMarketingPreferencesSchemas = {
  update: Joi.object({
    preferences: Joi.object({
      email: Joi.boolean().required(),
      sms: Joi.boolean().required(),
      whatsapp: Joi.boolean().required()
    }).required()
  }).required()
};
