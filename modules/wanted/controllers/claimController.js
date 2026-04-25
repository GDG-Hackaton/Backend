import claimService from '../services/claimService.js';
import { getMessage } from '../utils/messages.js';
import { createClaimSchema, reviewClaimSchema } from '../schemas/claim.schema.js';
import logger from '../../../utils/logger.js';

function handleError(error, res, preferredLanguage = 'en') {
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

//  Individual exported functions

export async function submitClaim(req, res) {
  try {
    const { id: postId } = req.params;
    const userId = req.user.id;
    const { messageToPoster, claimedPersonIndex } = req.body;
    const preferredLanguage = req.preferredLanguage || 'en';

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
    return handleError(error, res, req.preferredLanguage || 'en');
  }
}

export async function getPendingClaims(req, res) {
  try {
    const claims = await claimService.getPendingClaims(req.user.id);
    return res.json({ success: true, data: claims });
  } catch (error) {
    return handleError(error, res, req.preferredLanguage || 'en');
  }
}

export async function getMyClaims(req, res) {
  try {
    const claims = await claimService.getMyClaims(req.user.id);
    return res.json({ success: true, data: claims });
  } catch (error) {
    return handleError(error, res, req.preferredLanguage || 'en');
  }
}

export async function reviewClaim(req, res) {
  try {
   
      
    if (!req.user || !req.user.id) {
      console.error('=== AUTH FAILURE DEBUG ===');
      console.error('req.user is:', req.user);
      console.error('req.headers.authorization:', req.headers.authorization);
      console.error('Full headers:', JSON.stringify(req.headers, null, 2));
      console.error('========================');
      
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Please login again.',
      });
    }

     const { id: claimId } = req.params;
    const preferredLanguage = req.preferredLanguage || 'en';
    const validatedData = reviewClaimSchema(preferredLanguage).parse(req.body);
    const claim = await claimService.reviewClaim(
      claimId,
      req.user.id,
      validatedData,
      preferredLanguage,
    );



    return res.json({
      success: true,
      message: validatedData.status === 'approved'
        ? getMessage('success', 'claim_approved', preferredLanguage)
        : 'Claim rejected',
      data: claim,
    });
  } catch (error) {
    return handleError(error, res, req.preferredLanguage || 'en');
  }
}

export async function withdrawClaim(req, res) {
  try {
    await claimService.withdrawClaim(req.params.id, req.user.id);
    return res.json({ success: true, message: 'Claim withdrawn successfully' });
  } catch (error) {
    return handleError(error, res, req.preferredLanguage || 'en');
  }
}
