import { z } from 'zod';
import { getMessage } from '../utils/messages.js';

const getError = (key, lang = 'en') => {
  return getMessage('validation', key, lang);
};

export const createClaimSchema = (lang = 'en') => z.object({
  messageToPoster: z.string()
    .min(10, lang === 'am' 
      ? 'መልእክት ቢያንስ 10 ቁምፊዎች መሆን አለበት' 
      : 'Message must be at least 10 characters')
    .max(500, lang === 'am'
      ? 'መልእክት ከ500 ቁምፊዎች መብለጥ የለበትም'
      : 'Message cannot exceed 500 characters'),
  claimedPersonIndex: z.number().int().min(0).optional(),
});

export const reviewClaimSchema = (lang = 'en') => z.object({
  status: z.enum(['approved', 'rejected']),
  rejectionReason: z.string().max(500).optional(),
});

// Claim ID Parameter Schema
export const claimIdParamSchema = z.object({
  id: z.string().min(1),
});
