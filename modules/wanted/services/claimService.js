import { Claim, WantedPost, WantedProfile, ChatRoom } from '../index.js';
import { Message } from '../models/Message.js';
import { redis } from '../../../config/redis.js';
import { env } from '../../../config/env.js';
import notificationService from '../../../services/notificationService.js';
import chatService from './chatService.js';
import mongoose from 'mongoose';
import logger from '../../../utils/logger.js';

class ClaimService {
  /**
   * Submit a claim with proper validation
   */
  async submitClaim(postId, userId, claimData, preferredLanguage = 'en') {
    const session = await mongoose.startSession();
    
    try {
      session.startTransaction();

      // Get and validate post
      const post = await WantedPost.findById(postId).session(session);
      if (!post) {
        throw new Error('POST_NOT_FOUND');
      }

      // Validate post status
      if (post.status === 'expired') {
        throw new Error('POST_EXPIRED');
      }
      
      if (post.status === 'reconnected') {
        throw new Error('POST_ALREADY_CLAIMED');
      }

      // Check if poster is trying to claim their own post
      if (post.poster.toString() === userId.toString()) {
        throw new Error('CANNOT_CLAIM_OWN_POST');
      }

      // Check if user has already been approved for this post
      const alreadyApproved = post.approvedClaimants.some(
        id => id.toString() === userId.toString()
      );
      if (alreadyApproved) {
        throw new Error('POST_ALREADY_CLAIMED');
      }

      // Check if post is full (for group posts)
      if (post.isGroupPost && post.approvedClaimants.length >= post.maxClaimants) {
        throw new Error('POST_FULL');
      }

      // For non-group posts, check if already claimed
      if (!post.isGroupPost && post.status === 'claimed') {
        throw new Error('POST_ALREADY_CLAIMED');
      }

      // Check attempt limit (max 3 pending claims per post)
      const pendingAttempts = await Claim.countDocuments({
        post: postId,
        claimant: userId,
        status: 'pending',
      }).session(session);

      if (pendingAttempts >= 3) {
        throw new Error('MAX_ATTEMPTS_EXCEEDED');
      }

      // Get claimant profile
      const profile = await WantedProfile.findOne({ userId }).session(session);
      if (!profile) {
        throw new Error('PROFILE_NOT_FOUND');
      }

      // Create claim
      const attemptNumber = (await Claim.countDocuments({
        post: postId,
        claimant: userId,
      }).session(session)) + 1;

      const claim = await Claim.create([{
        post: postId,
        claimant: userId,
        claimantProfile: profile._id,
        messageToPoster: claimData.messageToPoster.trim(),
        claimedPersonIndex: claimData.claimedPersonIndex,
        attemptNumber,
        status: 'pending',
      }], { session });

      await session.commitTransaction();

      // Notify post owner (async, don't wait)
      this.notifyPosterAboutClaim(post, claim[0], profile, preferredLanguage)
        .catch(err => logger.error('Failed to notify poster', { error: err.message }));

      // Invalidate post cache
      await redis.del(`wanted:post:${postId}`);

      return {
        claim: claim[0],
        attemptNumber,
      };

    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  /**
   * Check if profile is complete enough to make claims
   */
  isProfileComplete(profile) {
    return !!(
      profile.realName &&
      profile.connectionCity &&
      (profile.phoneVerified || profile.telegramVerified)
    );
  }

  /**
   * Notify poster about new claim
   */
  async notifyPosterAboutClaim(post, claim, claimantProfile, language = 'en') {
    try {
      const posterProfile = await WantedProfile.findById(post.posterProfile);
      if (!posterProfile) return;

      const posterLanguage = posterProfile.preferredLanguage || language;
      const postTitle = this.getPostTitle(post, posterLanguage);
      const reviewUrl = `${env.FRONTEND_URL}/claims/${claim._id}/review`;

      await notificationService.sendNotification(post.poster, {
        type: 'new_claim',
        data: {
          claimId: claim._id,
          postTitle,
          claimantName: claimantProfile.realName,
          message: claim.messageToPoster,
          reviewUrl,
          language: posterLanguage,
        },
      });

      // If poster is online, send real-time notification via socket
      chatService.sendToUser(post.poster.toString(), 'new-claim', {
        claimId: claim._id,
        postId: post._id,
        claimantName: claimantProfile.realName,
        message: claim.messageToPoster.substring(0, 100),
        timestamp: new Date(),
      });

    } catch (error) {
      logger.error('Error notifying poster about claim', {
        error: error.message,
        postId: post._id,
        claimId: claim._id,
      });
    }
  }

  /**
   * Get pending claims for post owner
   */
  async getPendingClaims(userId) {
    // Get claims for posts owned by this user
    const userPosts = await WantedPost.find({ poster: userId }).distinct('_id');
    
    const claims = await Claim.find({
      post: { $in: userPosts },
      status: 'pending',
    })
      .populate({
        path: 'post',
        select: 'memoryText city year category isGroupPost',
      })
      .populate({
        path: 'claimantProfile',
        select: 'realName trustScore verifiedReconnector connectionCity avatarUrl',
      })
      .sort({ createdAt: -1 })
      .lean();

    return claims;
  }

  /**
   * Get user's own claims
   */
  async getMyClaims(userId) {
    return Claim.find({ claimant: userId })
      .populate({
        path: 'post',
        select: 'memoryText city year category status poster',
        populate: {
          path: 'posterProfile',
          select: 'realName avatarUrl',
        },
      })
      .populate('chatRoom')
      .sort({ createdAt: -1 })
      .lean();
  }

  /**
   * Review a claim (approve or reject)
   */
  async reviewClaim(claimId, reviewerId, decision, preferredLanguage = 'en') {
    const session = await mongoose.startSession();
    
    try {
      session.startTransaction();

      const claim = await Claim.findById(claimId)
        .populate('post')
        .populate('claimantProfile')
        .session(session);

      if (!claim) {
        throw new Error('CLAIM_NOT_FOUND');
      }

      // Verify reviewer is the post owner
      if (claim.post.poster.toString() !== reviewerId.toString()) {
        throw new Error('UNAUTHORIZED');
      }

      // Check claim is still pending
      if (claim.status !== 'pending') {
        throw new Error('CLAIM_ALREADY_REVIEWED');
      }

      // Update claim
      claim.status = decision.status;
      claim.reviewedBy = reviewerId;
      claim.reviewedAt = new Date();

      if (decision.status === 'rejected') {
        claim.rejectionReason = decision.rejectionReason || 'No reason provided';
      }

      await claim.save({ session });

      let chatRoom = null;

      if (decision.status === 'approved') {
        // Handle approval
        const post = claim.post;

        // Check if post is full
        if (post.approvedClaimants.length >= post.maxClaimants) {
          throw new Error('POST_FULL');
        }

        // Add to approved claimants
        post.approvedClaimants.push(claim.claimant);

        // Update post status if all spots filled
        if (post.approvedClaimants.length >= post.maxClaimants) {
          post.status = 'claimed';
        }

        // Update group post specific fields
        if (post.isGroupPost && claim.claimedPersonIndex !== undefined) {
          const personIndex = claim.claimedPersonIndex;
          if (post.soughtPeople[personIndex]) {
            post.soughtPeople[personIndex].claimedBy = claim.claimant;
            post.soughtPeople[personIndex].verified = true;
          }
        }

        await post.save({ session });

        // Create chat room
        chatRoom = await this.createChatRoomForClaim(claim, post, session);

        // Update trust scores
        await this.updateTrustScoresAfterApproval(claim, post, session);
      }

      await session.commitTransaction();

      // Notify claimant (async)
      this.notifyClaimantAboutDecision(claim, decision.status, preferredLanguage, chatRoom)
        .catch(err => logger.error('Failed to notify claimant', { error: err.message }));

      // Invalidate caches
      await redis.del(`wanted:post:${claim.post._id}`);
      await redis.del(`wanted:claim:${claimId}`);

      return {
        claim: claim.toObject(),
        chatRoomId: chatRoom?._id,
      };

    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  /**
   * Create chat room for approved claim
   */
  async createChatRoomForClaim(claim, post, session) {
    // Create chat room
    const chatRoom = await ChatRoom.create([{
      claim: claim._id,
      participants: [
        {
          user: post.poster,
          profile: post.posterProfile,
          role: 'poster',
        },
        {
          user: claim.claimant,
          profile: claim.claimantProfile._id || claim.claimantProfile,
          role: 'claimant',
        },
      ],
      isGroupChat: post.isGroupPost || false,
      maxParticipants: (post.maxClaimants || 1) + 1,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
    }], { session });

    // Create welcome message
    await Message.create([{
      chatRoom: chatRoom[0]._id,
      sender: claim.claimant,
      type: 'system',
      content: `Chat started! ${claim.claimantProfile.realName} has been verified as a connection.`,
      metadata: { systemAction: 'chat_created' },
    }], { session });

    return chatRoom[0];
  }

  /**
   * Update trust scores after claim approval
   */
  async updateTrustScoresAfterApproval(claim, post, session) {
    // Update claimant's trust score
    const claimantProfile = await WantedProfile.findById(
      claim.claimantProfile._id || claim.claimantProfile
    ).session(session);
    
    if (claimantProfile) {
      claimantProfile.trustScore = Math.min(100, claimantProfile.trustScore + 5);
      await claimantProfile.save({ session });
    }

    // Update poster's response rate (approving claims quickly increases trust)
    const posterProfile = await WantedProfile.findById(post.posterProfile).session(session);
    if (posterProfile) {
      posterProfile.trustScore = Math.min(100, posterProfile.trustScore + 1);
      await posterProfile.save({ session });
    }
  }

  /**
   * Notify claimant about decision
   */
  async notifyClaimantAboutDecision(claim, status, language = 'en', chatRoom = null) {
    try {
      const claimantId = claim.claimant.toString();
      const claimantProfile = await WantedProfile.findById(
        claim.claimantProfile._id || claim.claimantProfile
      );

      if (!claimantProfile) return;

      const userLanguage = claimantProfile.preferredLanguage || language;
      const postTitle = this.getPostTitle(claim.post, userLanguage);

      if (status === 'approved' && chatRoom) {
        await notificationService.sendNotification(claimantId, {
          type: 'claim_approved',
          data: {
            postTitle,
            chatUrl: `${env.FRONTEND_URL}/chat/${chatRoom._id}`,
            language: userLanguage,
          },
        });

        // Real-time notification
        chatService.sendToUser(claimantId, 'claim-approved', {
          claimId: claim._id,
          chatRoomId: chatRoom._id,
          postTitle,
        });
      } else {
        await notificationService.sendNotification(claimantId, {
          type: 'claim_rejected',
          data: {
            postTitle,
            reason: claim.rejectionReason,
            language: userLanguage,
          },
        });

        chatService.sendToUser(claimantId, 'claim-rejected', {
          claimId: claim._id,
          reason: claim.rejectionReason,
        });
      }
    } catch (error) {
      logger.error('Error notifying claimant', {
        error: error.message,
        claimId: claim._id,
      });
    }
  }

  /**
   * Withdraw a pending claim
   */
  async withdrawClaim(claimId, userId) {
    const session = await mongoose.startSession();
    
    try {
      session.startTransaction();

      const claim = await Claim.findOne({
        _id: claimId,
        claimant: userId,
        status: 'pending',
      }).session(session);

      if (!claim) {
        throw new Error('CLAIM_NOT_FOUND');
      }

      claim.status = 'withdrawn';
      await claim.save({ session });

      await session.commitTransaction();

      // Notify post owner
      this.notifyPosterAboutWithdrawal(claim).catch(err => 
        logger.error('Failed to notify about withdrawal', { error: err.message })
      );

      await redis.del(`wanted:claim:${claimId}`);

      return claim;

    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  /**
   * Notify poster about claim withdrawal
   */
  async notifyPosterAboutWithdrawal(claim) {
    const post = await WantedPost.findById(claim.post);
    if (!post) return;

    chatService.sendToUser(post.poster.toString(), 'claim-withdrawn', {
      claimId: claim._id,
      postId: post._id,
    });
  }


   // Get post title in preferred language
   
  getPostTitle(post, language = 'en') {
    if (post.memoryText?.[language]) {
      return post.memoryText[language].substring(0, 100);
    }
    return post.memoryText?.en || post.memoryText?.am || 'Memory post';
  }
}

export default new ClaimService();
