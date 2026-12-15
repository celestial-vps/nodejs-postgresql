import Joi from 'joi';

const segment = Joi.string().valid('champions', 'loyal', 'new', 'at_risk', 'dormant', 'promising');
const channel = Joi.string().valid('email', 'sms', 'whatsapp');

export const crmCampaignSchemas = {
  audience: Joi.object({ segment: segment.required(), channel: channel.required() }),
  create: Joi.object({
    name: Joi.string().trim().min(3).max(120).required(),
    segment: segment.required(),
    channel: channel.required(),
    message: Joi.string().trim().min(1).max(1000).required(),
    offerType: Joi.string().valid('percent', 'amount').required(),
    offerValue: Joi.number().positive().max(99999999.99).precision(2).required(),
    minimumSubtotal: Joi.number().min(0).max(999999999999.99).precision(2).default(0),
    couponCode: Joi.string().trim().uppercase().pattern(/^[A-Z0-9_-]{4,40}$/).required(),
    startsAt: Joi.date().iso().required(),
    endsAt: Joi.date().iso().greater(Joi.ref('startsAt')).required()
  }),
  id: Joi.object({ id: Joi.string().guid({ version: ['uuidv4', 'uuidv5'] }).required() })
};
