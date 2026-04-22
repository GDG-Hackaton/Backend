import { z } from 'zod';
import { getMessage } from '../utils/messages.js';

const getError = (key, lang = 'en', ...args) => {
  const msg = getMessage('validation', key, lang);
  return typeof msg === 'function' ? msg(...args) : msg;
};

// Create Post Schema
export const createPostSchema = (lang = 'en') => z.object({
    personDetails: z.object({
    personName: z.string().min(1, 'Person name is required').max(100),
    nickname: z.string().max(50).optional(),
    knownAs: z.string().min(1, 'What they knew you as is required').max(100),
  }),
  memoryText: z.object({
    en: z.string().max(2000).optional(),
    am: z.string().max(2000).optional(),
  }).refine(data => data.en || data.am, {
    message: getError('required_field', lang),
  }),
  
  city: z.string().min(1).max(100),
  country: z.string().max(100).optional(),
  year: z.number().int().min(1900).max(new Date().getFullYear()),
  timeframe: z.string().max(50).optional(),
  
  category: z.enum([
    'childhood_friend',
    'old_neighbor',
    'former_colleague',
    'school_friend',
    'community_member',
    'event_connection',
    'family_connection',
    'other'
  ]),
  
  isGroupPost: z.boolean().default(false),
  maxClaimants: z.number().int().min(1).max(5).default(1),
  soughtPeople: z.array(z.object({
    name: z.string().min(1),
    description: z.string().optional(),
  })).max(5).optional(),
  
  secretQuestions: z.array(z.object({
    question: z.object({
      en: z.string().min(1),
      am: z.string().min(1),
    }),
    answer: z.string().min(1),
    hint: z.object({
      en: z.string().optional(),
      am: z.string().optional(),
    }).optional(),
  })).min(2).max(3),
});

// Update Post Schema
export const updatePostSchema = (lang = 'en') => createPostSchema(lang).partial();

// Browse Posts Query Schema
export const browsePostsSchema = (lang = 'en') => z.object({
  city: z.string().transform(val => val === '' ? undefined : val).optional(),
  country: z.string().transform(val => val === '' ? undefined : val).optional(),
  year: z.string().optional().transform(val => {
    if (!val || val === '') return undefined;
    const parsed = parseInt(val, 10);
    return isNaN(parsed) ? undefined : parsed;
  }),
  category: z.preprocess(
    (val) => (val === '' ? undefined : val),
    z.enum([
      'childhood_friend',
      'old_neighbor',
      'former_colleague',
      'school_friend',
      'community_member',
      'event_connection',
      'family_connection',
      'other'
    ]).optional()
  ),
  search: z.string().transform(val => val === '' ? undefined : val).optional(),
  page: z.preprocess(
    (val) => (val === '' || !val ? '1' : val),
    z.string().transform(val => parseInt(val, 10) || 1)
  ).default('1'),
  limit: z.preprocess(
    (val) => (val === '' || !val ? '20' : val),
    z.string().transform(val => parseInt(val, 10) || 20)
  ).default('20'),
  status: z.preprocess(
    (val) => (val === '' ? undefined : val),
    z.enum(['active', 'claimed', 'reconnected', 'expired']).optional()
  ),
});

// Post ID Parameter Schema
export const postIdParamSchema = z.object({
  id: z.string().min(1),
});
