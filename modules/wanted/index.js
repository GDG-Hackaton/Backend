
// Export all models
export { WantedProfile } from './models/WantedProfile.js';
export { WantedPost } from './models/WantedPost.js';
export { Claim } from './models/Claim.js';
export { ChatRoom } from './models/ChatRoom.js';
export { Message } from './models/Message.js';

// Export routes
export { default as wantedRoutes } from './routes/wantedRoutes.js';

// Export services
export { default as postService } from './services/postService.js';
export { default as claimService } from './services/claimService.js';
export { default as chatService } from './services/chatService.js';
export { default as trustService } from './services/trustService.js';
export { default as verificationService } from './services/verificationService.js';

// Export middleware
export * from './middleware/auth.js';
export * from './middleware/validate.js';
export * from './middleware/rateLimit.js';

export * as schemas from './schemas/index.js';
export * as messages from './utils/messages.js';
