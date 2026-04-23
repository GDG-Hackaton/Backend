import jwt from "jsonwebtoken";
import { WantedProfile } from "../models/WantedProfile.js";
import { WantedPost } from "../models/WantedPost.js";
import { Claim } from "../models/Claim.js";
import { getMessage } from "../utils/messages.js";
import { env } from "../../../config/env.js";
import logger from "../../../utils/logger.js";

const getTokenFromRequest = (req) =>
  req.headers.authorization?.replace("Bearer ", "") ||
  req.cookies?.token ||
  req.query.token;

const getRequestLanguage = (req) =>
  req.headers["accept-language"]?.split(",")[0]?.split("-")[0] || "en";

const touchProfileActivity = (profile) => {
  if (!profile) {
    return;
  }

  const lastActiveAt = profile.lastActive
    ? new Date(profile.lastActive).getTime()
    : 0;
  const shouldUpdate = Date.now() - lastActiveAt >= 5 * 60 * 1000;

  if (!shouldUpdate) {
    return;
  }

  void WantedProfile.updateOne(
    { _id: profile._id },
    { $set: { lastActive: new Date() } },
  ).catch((error) => {
    logger.warn("Failed to update wanted profile activity timestamp", {
      profileId: profile._id?.toString(),
      error: error.message,
    });
  });
};

export const verifyToken = async (req, res, next) => {
  try {
    const token = getTokenFromRequest(req);

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "No token provided",
      });
    }

    req.user = jwt.verify(token, env.JWT_SECRET);
    return next();
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      return res.status(401).json({
        success: false,
        message: "Token expired",
        code: "TOKEN_EXPIRED",
      });
    }

    if (error.name === "JsonWebTokenError") {
      return res.status(401).json({
        success: false,
        message: "Invalid token",
        code: "INVALID_TOKEN",
      });
    }

    logger.error("Wanted auth token verification failed", {
      error: error.message,
      stack: error.stack,
    });

    return res.status(500).json({
      success: false,
      message: "Authentication error",
    });
  }
};

export const requireWantedAuth = async (req, res, next) => {
  try {
    return verifyToken(req, res, async () => {
      if (!req.user?.id) {
        return res.status(401).json({
          success: false,
          message: getMessage("error", "unauthorized", req.preferredLanguage),
        });
      }

      const profile = await WantedProfile.findOne({ userId: req.user.id });

      if (!profile) {
        return res.status(202).json({
          success: false,
          code: "PROFILE_REQUIRED",
          message: "Please create a wanted profile",
          redirectTo: "/wanted/profile/create",
        });
      }

      req.wantedProfile = profile;
      req.preferredLanguage = profile.preferredLanguage || "en";
      touchProfileActivity(profile);

      return next();
    });
  } catch (error) {
    logger.error("Wanted auth middleware error", {
      error: error.message,
      stack: error.stack,
    });
    return res.status(500).json({
      success: false,
      message: getMessage(
        "error",
        "server_error",
        req.preferredLanguage || "en",
      ),
    });
  }
};

export const requireBaseAuthWithProfile = async (req, res, next) => {
  try {
    return verifyToken(req, res, async () => {
      if (!req.user?.id) {
        return res.status(401).json({
          success: false,
          message: getMessage("error", "unauthorized", req.preferredLanguage),
        });
      }

      const profile = await WantedProfile.findOne({ userId: req.user.id });

      if (profile) {
        req.wantedProfile = profile;
        req.preferredLanguage = profile.preferredLanguage || "en";
        touchProfileActivity(profile);
      }

      return next();
    });
  } catch (error) {
    logger.error("Base auth with profile middleware error", {
      error: error.message,
      stack: error.stack,
    });
    return res.status(500).json({
      success: false,
      message: getMessage(
        "error",
        "server_error",
        req.preferredLanguage || "en",
      ),
    });
  }
};

export const requireBaseAuth = async (req, res, next) => {
  req.preferredLanguage = getRequestLanguage(req);

  try {
    return verifyToken(req, res, () => next());
  } catch (error) {
    logger.error("Base auth middleware error", {
      error: error.message,
      stack: error.stack,
    });
    return res.status(500).json({
      success: false,
      message: getMessage(
        "error",
        "server_error",
        req.preferredLanguage || "en",
      ),
    });
  }
};

export const optionalWantedAuth = async (req, res, next) => {
  req.preferredLanguage = getRequestLanguage(req);

  try {
    const token = getTokenFromRequest(req);

    if (!token) {
      next();
      return;
    }

    try {
      req.user = jwt.verify(token, env.JWT_SECRET);
      const profile = await WantedProfile.findOne({ userId: req.user.id });
      req.wantedProfile = profile;
      req.preferredLanguage =
        profile?.preferredLanguage || req.preferredLanguage;
      touchProfileActivity(profile);
    } catch (error) {
      logger.warn("Optional wanted auth rejected token", {
        error: error.message,
      });
    }

    next();
  } catch (error) {
    logger.error("Optional wanted auth middleware error", {
      error: error.message,
      stack: error.stack,
    });
    req.preferredLanguage = "en";
    next();
  }
};

export const requireVerifiedPhone = async (req, res, next) => {
  try {
    const profile = req.wantedProfile;

    if (!profile || !profile.phoneVerified) {
      return res.status(403).json({
        success: false,
        message:
          req.preferredLanguage === "am"
            ? "Phone verification required for this action"
            : "Phone verification required for this action",
        code: "PHONE_VERIFICATION_REQUIRED",
      });
    }

    next();
  } catch (error) {
    next(error);
  }
};

export const requireTrustScore = (minimumScore) => {
  return async (req, res, next) => {
    try {
      const profile = req.wantedProfile;

      if (!profile || profile.trustScore < minimumScore) {
        return res.status(403).json({
          success: false,
          message:
            req.preferredLanguage === "am"
              ? `á‹­áˆ…áŠ• á‰°áŒá‰£áˆ­ áˆˆáˆ›áŠ¨áŠ“á‹ˆáŠ• ${minimumScore}+ á‹¨áŠ¥áˆáŠá‰µ áŠáŒ¥á‰¥ á‹«áˆµáˆáˆáŒ‹áˆ`
              : `Trust score of ${minimumScore}+ required for this action`,
          code: "TRUST_SCORE_INSUFFICIENT",
          currentScore: profile?.trustScore || 0,
        });
      }

      next();
    } catch (error) {
      next(error);
    }
  };
};

export const isPostOwner = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const post = await WantedPost.findById(id);

    if (!post) {
      return res.status(404).json({
        success: false,
        message: getMessage("error", "post_not_found", req.preferredLanguage),
      });
    }

    if (post.poster.toString() !== userId.toString()) {
      return res.status(403).json({
        success: false,
        message: getMessage("error", "unauthorized", req.preferredLanguage),
      });
    }

    req.post = post;
    next();
  } catch (error) {
    next(error);
  }
};

export const isClaimOwner = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const claim = await Claim.findById(id);

    if (!claim) {
      return res.status(404).json({
        success: false,
        message: getMessage("error", "claim_not_found", req.preferredLanguage),
      });
    }

    if (claim.claimant.toString() !== userId.toString()) {
      return res.status(403).json({
        success: false,
        message: getMessage("error", "unauthorized", req.preferredLanguage),
      });
    }

    req.claim = claim;
    next();
  } catch (error) {
    next(error);
  }
};
