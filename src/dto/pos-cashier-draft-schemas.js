import Joi from 'joi';

const uuid = Joi.string().uuid();
const product = Joi.object().unknown(true);

export const posCashierDraftSchemas = {
  create: Joi.object({
    id: uuid.required(),
    name: Joi.string().trim().min(1).max(120).required(),
    warehouseId: uuid.required(),
    items: Joi.array().items(Joi.object({
      product: product.required(),
      quantity: Joi.number().integer().min(1).max(100000).required(),
      serialNumbers: Joi.array().items(Joi.string().trim().max(160)).max(100000).default([]),
      note: Joi.string().trim().max(500).allow('', null)
    }).unknown(false)).min(1).max(100).required(),
    customerId: uuid.allow('', null).default(''),
    discountAmount: Joi.number().min(0).allow(null).default(null),
    couponCode: Joi.string().trim().uppercase().max(40).allow('').default(''),
    loyaltyPoints: Joi.number().integer().min(0).max(10000000).default(0),
    channel: Joi.string().valid('in_store', 'online', 'phone', 'marketplace').default('in_store'),
    fulfillmentType: Joi.string().valid('counter', 'pickup', 'delivery').default('counter'),
    recipientName: Joi.string().trim().max(160).allow('').default(''),
    deliveryAddress: Joi.string().trim().max(1000).allow('').default(''),
    pickupLocation: Joi.string().trim().max(240).allow('').default(''),
    createdAt: Joi.date().iso().optional()
  }).unknown(false),
  id: Joi.object({ id: uuid.required() })
};
