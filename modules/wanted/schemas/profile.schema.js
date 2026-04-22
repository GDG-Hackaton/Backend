import { z } from 'zod';
import { getMessage } from '../utils/messages.js';

const getError = (key, lang = 'en') => {
  return getMessage('validation', key, lang);
};

export const createProfileSchema = (lang = 'en') => z.object({
  realName: z.string({
    required_error: getError('required_field', lang)
  }).min(2, getError('min_length', lang, 2))
    .max(100, getError('max_length', lang, 100)),
  
  displayName: z.string()
    .max(100, getError('max_length', lang, 100))
    .optional(),
  
  isEthiopianHeritage: z.boolean().default(true),
  
  connectionCity: z.string({
    required_error: getError('required_field', lang)
  }).min(1, getError('required_field', lang))
    .max(100, getError('max_length', lang, 100)),
  
  connectionCountry: z.string()
    .max(100, getError('max_length', lang, 100))
    .optional(),
  
  phoneNumber: z.string()
    .regex(/^\+?[1-9]\d{1,14}$/, getError('invalid_phone', lang))
    .or(z.literal(''))
    .optional(),
  
  preferredLanguage: z.enum(['en', 'am']).default('en'),
  
  privacySettings: z.object({
    showInSearch: z.boolean().default(true),
    allowNotifications: z.boolean().default(true),
  }).default({}),
});

export const updateProfileSchema = (lang = 'en') => createProfileSchema(lang).partial();

export const secretQuestionSchema = (lang = 'en') => z.object({
  question: z.object({
    en: z.string().min(1, getError('required_field', lang)),
    am: z.string().min(1, getError('required_field', lang)),
  }),
  answer: z.string().min(1, getError('required_field', lang)),
  hint: z.object({
    en: z.string().optional(),
    am: z.string().optional(),
  }).optional(),
});
export const userIdParamSchema = z.object({
  userId: z.string().min(1),
});
