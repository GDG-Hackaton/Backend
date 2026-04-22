import bcrypt from 'bcrypt';
import { Claim, WantedPost, WantedProfile, ChatRoom } from '../index.js';
import { Message } from '../models/Message.js';
import { redis } from '../../../config/redis.js';
import { env } from '../../../config/env.js';
import notificationService from '../../../services/notificationService.js';
import logger from '../../../utils/logger.js';

class ClaimService {
  getPostTitle(post, language = 'en') {
    return post.memoryText?.[language] || post.memoryText?.en || post.memoryText?.am || 'Memory post';
  }

  logNotificationOutcome(event, targetUserId, result, meta = {}) {
    if (result.email || result.telegram) {
      logger.info('Notification delivered', {
        event,
        targetUserId: targetUserId?.toString?.() || String(targetUserId),
        email: result.email,
        telegram: result.telegram,
        skipped: result.skipped || [],
        ...meta,
      });
      return;
    }

    logger.warn('Notification was not delivered', {
      event,
      targetUserId: targetUserId?.toString?.() || String(targetUserId),
      skipped: result.skipped || [],
      ...meta,
    });
  }

  async submitClaim(postId, userId, claimData, preferredLanguage = 'en') {
    if (!postId || !userId) {
      throw new Error('INVALID_CLAIM_REQUEST');
    }

    if (!claimData || !Array.isArray(claimData.answers) || claimData.answers.length === 0) {
      throw new Error('INVALID_CLAIM_REQUEST');
    }

    const post = await WantedPost.findById(postId);

    if (!post) {
      throw new Error('POST_NOT_FOUND');
    }

    if (post.status !== 'active') {
      throw new Error(post.status === 'expired' ? 'POST_EXPIRED' : 'POST_ALREADY_CLAIMED');
    }

    if (post.poster.toString() === userId.toString()) {
      throw new Error('CANNOT_CLAIM_OWN_POST');
    }

    const canSubmit = await Claim.canSubmitClaim(postId, userId);

    if (!canSubmit) {
      throw new Error('MAX_ATTEMPTS_EXCEEDED');
    }

    const profile = await WantedProfile.findOne({ userId });

    if (!profile) {
      throw new Error('PROFILE_NOT_FOUND');
    }

    const verificationResults = await this.verifyAnswers(post.secretQuestions, claimData.answers);
    const attemptNumber =
      (await Claim.countDocuments({
        post: postId,
        claimant: userId,
      })) + 1;

    const claim = await Claim.create({
      post: postId,
      claimant: userId,
      claimantProfile: profile._id,
      answers: claimData.answers,
      messageToPoster: claimData.messageToPoster,
      claimedPersonIndex: claimData.claimedPersonIndex,
      attemptNumber,
    });

    if (post.isGroupPost && claimData.claimedPersonIndex !== undefined) {
      const personIndex = claimData.claimedPersonIndex;

      if (post.soughtPeople[personIndex] && !post.soughtPeople[personIndex].claimedBy) {
        post.soughtPeople[personIndex].claimedBy = userId;
        await post.save();
      }
    }

    await this.notifyPosterAboutClaim(post, claim, profile, preferredLanguage);

    await redis.setex(`wanted:claim:${claim._id}`, 3600, JSON.stringify(claim));

    return {
      claim,
      verificationResults,
      attemptNumber,
    };
  }

  async verifyAnswers(secretQuestions, providedAnswers) {
    const results = [];

    for (const provided of providedAnswers) {
      const question = secretQuestions[provided.questionIndex];

      if (!question) {
        results.push({
          questionIndex: provided.questionIndex,
          correct: false,
          reason: 'Invalid question index',
        });
        continue;
      }

      const isCorrect = await bcrypt.compare(
        provided.answer.toLowerCase().trim(),
        question.answerHash,
      );

      results.push({
        questionIndex: provided.questionIndex,
        correct: isCorrect,
      });
    }

    return {
      results,
      totalCorrect: results.filter((entry) => entry.correct).length,
      totalQuestions: secretQuestions.length,
      passed: results.every((entry) => entry.correct),
    };
  }

  async notifyPosterAboutClaim(post, claim, claimantProfile, language = 'en') {
    try {
      const posterProfile = await WantedProfile.findById(post.posterProfile);

      if (!posterProfile) {
        logger.warn('Claim notification skipped because poster profile was not found', {
          postId: post._id?.toString(),
          claimId: claim._id?.toString(),
        });
        return;
      }

      const posterLanguage = posterProfile.preferredLanguage || language;
      const postTitle = this.getPostTitle(post, posterLanguage);
      const postUrl = `${env.FRONTEND_URL}/wanted/post/${post._id}`;
      const notificationResult = await notificationService.sendNotification(post.poster, {
        type: 'claim_notification',
        data: {
          posterId: post.poster.toString(),
          claim,
          claimantProfile: {
            realName: claimantProfile.realName,
          },
          postTitle,
          postUrl,
          claimId: claim._id.toString(),
          language: posterLanguage,
        },
      });

      this.logNotificationOutcome('claim_submitted', post.poster, notificationResult, {
        postId: post._id?.toString(),
        claimId: claim._id?.toString(),
      });
    } catch (error) {
      logger.error('Failed to notify poster about claim', {
        error: error.message,
        stack: error.stack,
        postId: post._id?.toString(),
        claimId: claim._id?.toString(),
      });
    }
  }

  async getPendingClaims(posterId) {
    const claims = await Claim.getPendingForPoster(posterId);

    return Claim.populate(claims, [
      { path: 'post', select: 'memoryText city year category' },
      { path: 'claimantProfile', select: 'realName trustScore verifiedReconnector' },
    ]);
  }

  async getMyClaims(userId) {
    return Claim.find({ claimant: userId })
      .populate({
        path: 'post',
        select: 'memoryText city year category status poster',
        populate: {
          path: 'posterProfile',
          select: 'realName',
        },
      })
      .sort({ createdAt: -1 });
  }

  async reviewClaim(claimId, reviewerId, decision, preferredLanguage = 'en') {
    const claim = await Claim.findById(claimId).populate('post').populate('claimantProfile');

    if (!claim) {
      throw new Error('CLAIM_NOT_FOUND');
    }

    if (claim.post.poster.toString() !== reviewerId.toString()) {
      throw new Error('UNAUTHORIZED');
    }

    if (claim.status !== 'pending') {
      throw new Error('CLAIM_ALREADY_REVIEWED');
    }

    claim.status = decision.status;
    claim.reviewedBy = reviewerId;
    claim.reviewedAt = new Date();

    if (decision.status === 'rejected') {
      claim.rejectionReason = decision.rejectionReason;
    }

    await claim.save();

    const chatRoom =
      decision.status === 'approved' ? await this.handleApprovedClaim(claim) : null;

    await this.notifyClaimantAboutDecision(claim, decision.status, preferredLanguage, chatRoom);
    await redis.del(`wanted:claim:${claimId}`);

    const result = claim.toObject();

    if (chatRoom) {
      result.chatRoomId = chatRoom._id;
    }

    return result;
  }

  async handleApprovedClaim(claim) {
    const post = claim.post;

    if (post.approvedClaimants.length >= post.maxClaimants) {
      throw new Error('POST_FULL');
    }

    post.approvedClaimants.push(claim.claimant);

    if (post.approvedClaimants.length >= post.maxClaimants) {
      post.status = 'claimed';
    }

    if (post.isGroupPost && claim.claimedPersonIndex !== undefined) {
      const personIndex = claim.claimedPersonIndex;

      if (post.soughtPeople[personIndex]) {
        post.soughtPeople[personIndex].verified = true;
      }
    }

    await post.save();

    const chatRoom = await ChatRoom.create({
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
      isGroupChat: post.isGroupPost,
      maxParticipants: post.maxClaimants + 1,
    });

    await Message.create({
      chatRoom: chatRoom._id,
      sender: post.poster,
      type: 'system',
      content: `${claim.claimantProfile.realName} has joined the chat`,
      metadata: {
        systemAction: 'user_joined',
      },
    });

    const claimantProfile = await WantedProfile.findById(claim.claimantProfile._id || claim.claimantProfile);

    if (claimantProfile) {
      claimantProfile.trustScore = Math.min(100, claimantProfile.trustScore + 2);
      await claimantProfile.save();
    }

    return chatRoom;
  }

  async notifyClaimantAboutDecision(claim, status, language = 'en', chatRoom = null) {
    try {
      const claimantId = claim.claimant?.toString?.() || claim.claimant;
      const claimant = await WantedProfile.findById(claim.claimantProfile._id || claim.claimantProfile);

      if (!claimant || !claimantId) {
        logger.warn('Claim decision notification skipped because claimant profile was not found', {
          claimId: claim._id?.toString(),
        });
        return;
      }

      const userLanguage = claimant.preferredLanguage || language;
      const postTitle = this.getPostTitle(claim.post, userLanguage);
      const notificationType = status === 'approved' ? 'claim_approved' : 'claim_rejected';
      const notificationResult = await notificationService.sendNotification(claimantId, {
        type: notificationType,
        data:
          status === 'approved' && chatRoom
            ? {
                claimantId,
                post: {
                  _id: chatRoom._id,
                  posterProfile: claim.post.posterProfile,
                },
                postTitle,
                chatUrl: `${env.FRONTEND_URL}/wanted/chat/${chatRoom._id}`,
                language: userLanguage,
              }
            : {
                postTitle,
                language: userLanguage,
              },
      });

      this.logNotificationOutcome('claim_reviewed', claimantId, notificationResult, {
        claimId: claim._id?.toString(),
        decision: status,
      });
    } catch (error) {
      logger.error('Failed to notify claimant about claim decision', {
        error: error.message,
        stack: error.stack,
        claimId: claim._id?.toString(),
      });
    }
  }

  async withdrawClaim(claimId, userId) {
    if (!claimId || !userId) {
      throw new Error('INVALID_CLAIM_REQUEST');
    }

    const claim = await Claim.findOne({
      _id: claimId,
      claimant: userId,
      status: 'pending',
    });

    if (!claim) {
      throw new Error('CLAIM_NOT_FOUND');
    }

    claim.status = 'withdrawn';
    await claim.save();
    await redis.del(`wanted:claim:${claimId}`);

    return claim;
  }
}

export default new ClaimService();
