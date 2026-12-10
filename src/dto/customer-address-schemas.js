import Joi from 'joi';

const fields = {
  label: Joi.string().trim().min(1).max(80),
  recipientName: Joi.string().trim().min(1).max(160),
  phone: Joi.string().trim().min(5).max(30),
  address: Joi.string().trim().min(3).max(500),
  city: Joi.string().trim().min(1).max(120),
  province: Joi.string().trim().max(120).allow('', null),
  postalCode: Joi.string().trim().max(20).allow('', null),
  notes: Joi.string().trim().max(300).allow('', null),
  isDefault: Joi.boolean()
};

export const customerAddressSchemas = {
  create: Joi.object(Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value.required()]))).required(),
  update: Joi.object(fields).min(1).required()
};
