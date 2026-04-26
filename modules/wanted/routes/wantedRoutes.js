import { Router } from 'express';
import postController from '../controllers/postController.js';
import { submitClaim, getPendingClaims, getMyClaims, reviewClaim, withdrawClaim } from '../controllers/claimController.js';
import chatController from '../controllers/chatController.js';
import profileController from '../controllers/profileController.js';
import verificationController from '../controllers/verificationController.js';
import successStoryController from '../controllers/successStoryController.js';
import { 
  requireBaseAuth, 
  requireWantedAuth, 
  optionalWantedAuth,
  requireBaseAuthWithProfile 
} from '../middleware/auth.js';
import { validate, validateQuery, validateParams } from '../middleware/validate.js';
import { rateLimiters } from '../middleware/rateLimit.js';
import { chatUpload, profileUpload, handleUploadError } from '../middleware/upload.js';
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

// UPDATE the success stories routes:
import multer from 'multer';
const storyUpload = multer({ 
  dest: 'uploads/temp/',
  limits: { fileSize: 10 * 1024 * 1024, files: 5 }
});

// Get stories with filters
router.get('/stories', 
  optionalWantedAuth,
  successStoryController.getStories
);

// Get single story detail
router.get('/stories/:postId', 
  optionalWantedAuth,
  successStoryController.getStoryDetail
);

// Share a new story (with images)
router.post('/stories/share', 
  requireWantedAuth,
  storyUpload.array('photos', 5),
  validate(z.object({
    postId: z.string(),
    title: z.object({ en: z.string().optional(), am: z.string().optional() }).optional(),
    story: z.object({ en: z.string().optional(), am: z.string().optional() }).optional(),
  })),
  successStoryController.shareStory
);

// Like/Unlike a story
router.post('/stories/:postId/like', 
  optionalWantedAuth,
  successStoryController.likeStory
);

// Add comment to story
router.post('/stories/:postId/comment', 
  requireWantedAuth,
  validate(z.object({ content: z.string().min(1).max(500) })),
  successStoryController.addComment
);

// Get my stories
router.get('/my-stories', 
  requireWantedAuth,
  successStoryController.getMyStories
);

// Get featured stories
router.get('/stories/featured', 
  optionalWantedAuth,
  successStoryController.getFeaturedStories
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


// PROFILE ROUTES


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

router.post(
  '/profile/avatar',
  requireWantedAuth,
  profileUpload.single('avatar'),
  handleUploadError,
  profileController.uploadAvatar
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


// VERIFICATION ROUTES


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


// POST MANAGEMENT ROUTES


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


// CLAIM ROUTES
router.post(
  '/posts/:id/claim',
//   rateLimiters.claim,
  requireWantedAuth,
  validateParams(z.object({ id: z.string() })),
  validate(createClaimSchema),submitClaim
);

router.get(
  '/claims/pending',
  requireWantedAuth,
  getPendingClaims
);

router.get(
  '/claims/my',
  requireWantedAuth,getMyClaims
);

router.post(
  '/claims/:id/review',
  rateLimiters.claim,
  requireWantedAuth,
  validateParams(z.object({ id: z.string() })),
  validate(reviewClaimSchema),reviewClaim
);

router.post(
  '/claims/:claimId/review',
  rateLimiters.claim,
  requireWantedAuth,
  validateParams(z.object({ claimId: z.string() })),
  reviewClaim
);

router.post(
  '/claims/:id/withdraw',
  requireWantedAuth,
  validateParams(z.object({ id: z.string() })),withdrawClaim
);


// CHAT ROUTES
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
  rateLimiters.message,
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
  '/chat/upload/voice',
  requireWantedAuth,
  chatUpload.single('voice'),
  handleUploadError,
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, message: 'No file uploaded' });
      }
      
      const url = `/uploads/chat/${req.file.filename}`;
      res.json({
        success: true,
        data: { url, duration: req.body.duration }
      });
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  }
);

router.post(
  '/chat/:roomId/leave',
  requireWantedAuth,
  validateParams(z.object({ roomId: z.string() })),
  chatController.leaveChatRoom
);

export default router;
