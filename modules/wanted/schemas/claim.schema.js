import { z } from 'zod';
import { getMessage } from '../utils/messages.js';

const getError = (key, lang = 'en') => {
  return getMessage('validation', key, lang);
};

export const createClaimSchema = (lang = 'en') => z.object({
  answers: z.array(z.object({
    questionIndex: z.number().int().min(0),
    answer: z.string().min(1, getError('required_field', lang)),
  })).min(2),
  
  messageToPoster: z.string()
    .max(500, getError('max_length', lang, 500))
    .optional(),
  
  claimedPersonIndex: z.number().int().min(0).optional(),
});

export const reviewClaimSchema = (lang = 'en') => z.object({
  status: z.enum(['approved', 'rejected'], {
    required_error: getError('required_field', lang)
  }),
  rejectionReason: z.string().optional(),
});

// Claim ID Parameter Schema
export const claimIdParamSchema = z.object({
  id: z.string().min(1),
});
