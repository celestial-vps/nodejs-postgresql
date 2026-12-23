import Joi from 'joi';

const uuid = Joi.string().guid({ version: ['uuidv4', 'uuidv5'] });

export const customerEngagementSchemas = {
  productParams: Joi.object({ productId: uuid.required() }),
  shareId: Joi.object({ id: uuid.required() }),
  shareToken: Joi.object({ token: Joi.string().length(43).pattern(/^[A-Za-z0-9_-]+$/).required() }),
  wishlistCreate: Joi.object({ productId: uuid.required() }),
  compatibilityList: Joi.object({ productId: uuid.required() }),
  compatibilityId: Joi.object({ id: uuid.required() }),
  compatibilityCreate: Joi.object({
    productId: uuid.required(),
    compatibleProductId: uuid.required().invalid(Joi.ref('productId')),
    note: Joi.string().trim().max(240).allow('', null)
  }),
  surveyCreate: Joi.object({
    saleId: uuid.required(),
    rating: Joi.number().integer().min(1).max(5).required(),
    reason: Joi.string().trim().max(1000).allow('', null)
  })
};
