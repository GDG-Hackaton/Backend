import { Router } from 'express';
import postController from '../controllers/postController.js';
import claimController from '../controllers/claimController.js';
import chatController from '../controllers/chatController.js';
import profileController from '../controllers/profileController.js';
import verificationController from '../controllers/verificationController.js';
import videoCallController from '../controllers/videoCallController.js';
import successStoryController from '../controllers/successStoryController.js';
import { 
  requireBaseAuth, 
  requireWantedAuth, 
  optionalWantedAuth,
  requireBaseAuthWithProfile 
} from '../middleware/auth.js';
import { validate, validateQuery, validateParams } from '../middleware/validate.js';
import { rateLimiters } from '../middleware/rateLimit.js';
import { chatUpload, handleUploadError } from '../middleware/upload.js';
import { 
  createPostSchema, 
  updatePostSchema, 
  browsePostsSchema 
} from '../schemas/post.schema.js';
import { 
  createClaimSchema, 
  reviewClaimSchema 
} from '../schemas/claim.schema.js';
import { 
  createProfileSchema, 
  updateProfileSchema 
} from '../schemas/profile.schema.js';
import { z } from 'zod';

const router = Router();

// ============================================================================
// PUBLIC ROUTES (No authentication required)
// ============================================================================

router.get(
  '/posts',
//   rateLimiters.browse,
  optionalWantedAuth,
  validateQuery(browsePostsSchema),
  postController.browsePosts
);

router.get(
  '/posts/:id',
//   rateLimiters.api,
  optionalWantedAuth,
  validateParams(z.object({ id: z.string() })),
  postController.getPost
);

router.post(
  '/posts/:id/share',
//   rateLimiters.api,
  optionalWantedAuth,
  validateParams(z.object({ id: z.string() })),
  postController.generateShareLink
);

router.get(
  '/stories',
  optionalWantedAuth,
  validateQuery(z.object({
    page: z.string().transform(Number).optional(),
    limit: z.string().transform(Number).optional(),
  })),
  successStoryController.getStories
);

router.get(
  '/stories/featured',
  optionalWantedAuth,
  successStoryController.getFeaturedStories
);

router.post(
  '/stories/:postId/like',
  optionalWantedAuth,
  validateParams(z.object({ postId: z.string() })),
  successStoryController.likeStory
);

router.get(
  '/impact-stats',
  optionalWantedAuth,
  successStoryController.getImpactStats
);

router.get(
  '/profile/:userId',
  optionalWantedAuth,
  validateParams(z.object({ userId: z.string() })),
  profileController.getPublicProfile
);

// ============================================================================
// PROFILE ROUTES
// ============================================================================

router.post(
  '/profile',
//   rateLimiters.api,
  requireBaseAuth,
  validate(createProfileSchema),
  profileController.createProfile
);

router.get(
  '/profile',
  requireBaseAuthWithProfile,
  profileController.getProfile
);

router.put(
  '/profile',
  requireWantedAuth,
  validate(updateProfileSchema),
  profileController.updateProfile
);

router.delete(
  '/profile',
  requireWantedAuth,
  profileController.deleteProfile
);

// ============================================================================
// VERIFICATION ROUTES
// ============================================================================

router.get(
  '/verify/status',
  requireWantedAuth,
  verificationController.getVerificationStatus
);

router.post(
  '/verify/phone',
//   rateLimiters.verification,
  requireWantedAuth,
  validate(z.object({ phoneNumber: z.string() })),
  verificationController.sendPhoneCode
);

router.post(
  '/verify/phone/confirm',
  rateLimiters.verification,
  requireWantedAuth,
  validate(z.object({
    phoneNumber: z.string(),
    code: z.string().length(6),
  })),
  verificationController.verifyPhoneCode
);

router.post(
  '/verify/phone/resend',
  rateLimiters.verification,
  requireWantedAuth,
  verificationController.resendPhoneCode
);

router.post(
  '/verify/telegram',
  rateLimiters.verification,
  requireWantedAuth,
  verificationController.generateTelegramCode
);

// ============================================================================
// POST MANAGEMENT ROUTES
// ============================================================================

router.post(
  '/posts',
//   rateLimiters.createPost,
  requireWantedAuth,
  validate(createPostSchema),
  postController.createPost
);

router.get(
  '/posts/my/all',
  requireWantedAuth,
  validateQuery(z.object({
    status: z.enum(['active', 'claimed', 'reconnected', 'expired']).optional(),
  })),
  postController.getMyPosts
);

router.put(
  '/posts/:id',
  requireWantedAuth,
  validateParams(z.object({ id: z.string() })),
  validate(updatePostSchema),
  postController.updatePost
);

router.delete(
  '/posts/:id',
  requireWantedAuth,
  validateParams(z.object({ id: z.string() })),
  postController.deletePost
);

router.post(
  '/posts/:id/reconnected',
  requireWantedAuth,
  validateParams(z.object({ id: z.string() })),
  validate(z.object({
    successStory: z.object({
      title: z.object({ en: z.string().optional(), am: z.string().optional() }).optional(),
      story: z.object({ en: z.string().optional(), am: z.string().optional() }).optional(),
    }).optional(),
  })),
  postController.markReconnected
);

// ============================================================================
// CLAIM ROUTES
// ============================================================================

router.post(
  '/posts/:id/claim',
//   rateLimiters.claim,
  requireWantedAuth,
  validateParams(z.object({ id: z.string() })),
  validate(createClaimSchema),
  claimController.submitClaim
);

router.get(
  '/claims/pending',
  requireWantedAuth,
  claimController.getPendingClaims
);

router.get(
  '/claims/my',
  requireWantedAuth,
  claimController.getMyClaims
);

router.post(
  '/claims/:id/review',
  requireWantedAuth,
  validateParams(z.object({ id: z.string() })),
  validate(reviewClaimSchema),
  claimController.reviewClaim
);

router.post(
  '/claims/:id/withdraw',
  requireWantedAuth,
  validateParams(z.object({ id: z.string() })),
  claimController.withdrawClaim
);

// ============================================================================
// CHAT ROUTES
// ============================================================================

router.get(
  '/chat/rooms',
  requireWantedAuth,
  chatController.getChatRooms
);

router.get(
  '/chat/:roomId/messages',
  requireWantedAuth,
  validateParams(z.object({ roomId: z.string() })),
  validateQuery(z.object({
    page: z.string().transform(Number).optional(),
    limit: z.string().transform(Number).optional(),
  })),
  chatController.getChatHistory
);

router.post(
  '/chat/:roomId/messages',
//   rateLimiters.message,
  requireWantedAuth,
  validateParams(z.object({ roomId: z.string() })),
  validate(z.object({
    content: z.string(),
    type: z.enum(['text', 'photo', 'voice', 'contact']).default('text'),
    metadata: z.record(z.any()).optional(),
  })),
  chatController.sendMessage
);

router.post(
  '/chat/upload',
  requireWantedAuth,
  chatUpload.single('photo'),
  handleUploadError,
  chatController.uploadPhoto
);

router.post(
  '/chat/:roomId/leave',
  requireWantedAuth,
  validateParams(z.object({ roomId: z.string() })),
  chatController.leaveChatRoom
);

// ============================================================================
// VIDEO CALL ROUTES
// ============================================================================

router.post(
  '/chat/:roomId/video',
  requireWantedAuth,
  validateParams(z.object({ roomId: z.string() })),
  videoCallController.generateToken
);

router.post(
  '/chat/:roomId/video/end',
  requireWantedAuth,
  validateParams(z.object({ roomId: z.string() })),
  validate(z.object({
    callId: z.string(),
    duration: z.number().optional(),
  })),
  videoCallController.endCall
);

router.get(
  '/chat/:roomId/calls',
  requireWantedAuth,
  validateParams(z.object({ roomId: z.string() })),
  videoCallController.getCallHistory
);

// ============================================================================
// SUCCESS STORIES ROUTES
// ============================================================================

router.post(
  '/stories/share',
  requireWantedAuth,
  validate(z.object({
    postId: z.string(),
    title: z.object({ en: z.string().optional(), am: z.string().optional() }),
    story: z.object({ en: z.string().optional(), am: z.string().optional() }),
  })),
  successStoryController.shareStory
);

// ============================================================================
// WEBHOOK ROUTES
// ============================================================================

router.post(
  '/webhooks/zegocloud',
  videoCallController.webhookHandler
);

export default router;
