import Joi from 'joi';

const uuid = Joi.string().guid({ version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'] });
const metadata = Joi.object().max(50).unknown(true);
const preferences = Joi.object().max(50).unknown(true);

export const posRegisterSchemas = {
  registerCreate: Joi.object({
    branchId: uuid.required(),
    code: Joi.string().trim().min(1).max(40).required(),
    name: Joi.string().trim().min(1).max(120).required(),
    metadata: metadata.default({})
  }),
  registerUpdate: Joi.object({
    branchId: uuid,
    code: Joi.string().trim().min(1).max(40),
    name: Joi.string().trim().min(1).max(120),
    metadata
  }).min(1),
  preferencesUpdate: Joi.object({
    preferences: preferences.required()
  }),
  favoritesUpdate: Joi.object({
    productIds: Joi.array().items(uuid).unique().max(200).required(),
    categoryIds: Joi.array().items(uuid).unique().max(100).required()
  }),
  peripheralsUpdate: Joi.object({ peripherals: Joi.array().items(Joi.object({
    deviceId: Joi.string().trim().pattern(/^[a-zA-Z0-9_-]{1,80}$/).required(),
    kind: Joi.string().valid('receipt_printer','cash_drawer','scale','barcode_scanner').required(),
    name: Joi.string().trim().max(120).required(),
    transport: Joi.string().valid('browser_serial','browser_usb','local_bridge','network').required(),
    settings: Joi.object().max(30).unknown(true).default({}),
    enabled: Joi.boolean().default(true)
  })).max(20).unique('deviceId').required() }),
  peripheralHeartbeat: Joi.object({ status: Joi.string().valid('online','offline','error').required() })
};
