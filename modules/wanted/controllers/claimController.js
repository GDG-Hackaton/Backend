import claimService from '../services/claimService.js';
import { getMessage } from '../utils/messages.js';
import { createClaimSchema, reviewClaimSchema } from '../schemas/claim.schema.js';
import channelService from '../../../telegram/wanted/services/channelService.js';
import logger from '../../../utils/logger.js';

class ClaimController {
async submitClaim(req, res) {
  try {
    const { id: postId } = req.params;
    const userId = req.user.id;
    const { messageToPoster, claimedPersonIndex } = req.body;
    const preferredLanguage = req.preferredLanguage || 'en';

    console.log('📥 Claim submission:', { postId, userId, messageToPoster, claimedPersonIndex });

    // Validate message exists
    if (!messageToPoster || messageToPoster.trim().length < 10) {
      return res.status(400).json({
        success: false,
        message: preferredLanguage === 'am'
          ? 'መልእክት ቢያንስ 10 ቁምፊዎች መሆን አለበት'
          : 'Message must be at least 10 characters',
      });
    }

    const result = await claimService.submitClaim(
      postId,
      userId,
      { messageToPoster: messageToPoster.trim(), claimedPersonIndex },
      preferredLanguage
    );
  const chatHandler = (await import('../../socket/chatHandler.js')).default;
    chatHandler.handleNewClaim(result.claim);
    
    res.status(201).json({
      success: true,
      message: preferredLanguage === 'am'
        ? 'ጥያቄዎ በተሳካ ሁኔታ ቀርቧል'
        : 'Claim submitted successfully',
      data: {
        claim: result.claim,
        attemptNumber: result.attemptNumber,
      },
    });
  } catch (error) {
    console.error('Submit claim error:', error);
    
    if (error.message === 'POST_NOT_FOUND') {
      return res.status(404).json({ success: false, message: 'Post not found' });
    }
    if (error.message === 'POST_EXPIRED') {
      return res.status(400).json({ success: false, message: 'Post has expired' });
    }
    if (error.message === 'CANNOT_CLAIM_OWN_POST') {
      return res.status(400).json({ success: false, message: 'Cannot claim your own post' });
    }
    if (error.message === 'MAX_ATTEMPTS_EXCEEDED') {
      return res.status(400).json({ success: false, message: 'Maximum claim attempts exceeded' });
    }
    
    res.status(400).json({
      success: false,
      message: error.message || 'Failed to submit claim',
    });
  }
}

  async getPendingClaims(req, res) {
    try {
      const claims = await claimService.getPendingClaims(req.user.id);

      return res.json({
        success: true,
        data: claims,
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage || 'en');
    }
  }

  async getMyClaims(req, res) {
    try {
      const claims = await claimService.getMyClaims(req.user.id);

      return res.json({
        success: true,
        data: claims,
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage || 'en');
    }
  }

  async reviewClaim(req, res) {
    try {
      const { id: claimId } = req.params;
      const preferredLanguage = req.preferredLanguage || 'en';
      const validatedData = reviewClaimSchema(preferredLanguage).parse(req.body);

      const claim = await claimService.reviewClaim(
        claimId,
        req.user.id,
        validatedData,
        preferredLanguage,
      );

      if (validatedData.status === 'approved') {
        channelService.broadcastClaimUpdate(claim.post, claim.claimantProfile).catch((error) => {
          logger.error('Claim broadcast failed', { error: error.message, stack: error.stack });
        });
      }

      return res.json({
        success: true,
        message:
          validatedData.status === 'approved'
            ? getMessage('success', 'claim_approved', preferredLanguage)
            : 'Claim rejected',
        data: claim,
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage || 'en');
    }
  }

  async withdrawClaim(req, res) {
    try {
      await claimService.withdrawClaim(req.params.id, req.user.id);

      return res.json({
        success: true,
        message: 'Claim withdrawn successfully',
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage || 'en');
    }
  }

  handleError(error, res, preferredLanguage = 'en') {
    logger.error('Claim controller error', { error: error.message, stack: error.stack });

    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        message: getMessage('error', 'validation_error', preferredLanguage),
        errors: error.errors,
      });
    }

    const errorMap = {
      INVALID_CLAIM_REQUEST: { status: 400, key: 'validation_error' },
      POST_NOT_FOUND: { status: 404, key: 'post_not_found' },
      POST_EXPIRED: { status: 400, key: 'post_expired' },
      POST_ALREADY_CLAIMED: { status: 400, key: 'post_already_claimed' },
      CANNOT_CLAIM_OWN_POST: { status: 400, key: 'cannot_claim_own_post' },
      MAX_ATTEMPTS_EXCEEDED: { status: 400, key: 'max_attempts_exceeded' },
      PROFILE_NOT_FOUND: { status: 404, key: 'profile_not_found' },
      CLAIM_NOT_FOUND: { status: 404, key: 'claim_not_found' },
      CLAIM_ALREADY_REVIEWED: { status: 400, key: 'claim_already_reviewed' },
      POST_FULL: { status: 400, key: 'post_full' },
      UNAUTHORIZED: { status: 403, key: 'unauthorized' },
    };

    const mapped = errorMap[error.message];

    if (mapped) {
      return res.status(mapped.status).json({
        success: false,
        message: getMessage('error', mapped.key, preferredLanguage),
      });
    }

    return res.status(500).json({
      success: false,
      message: getMessage('error', 'server_error', preferredLanguage),
    });
  }
}

export default new ClaimController();
