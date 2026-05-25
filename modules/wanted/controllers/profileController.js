import { WantedProfile } from '../models/WantedProfile.js';
import { WantedPost } from '../models/WantedPost.js';
import { Claim } from '../models/Claim.js';
import trustService from '../services/trustService.js';
import { getMessage } from '../utils/messages.js';
import logger from '../../../utils/logger.js';
import { buildPublicAssetUrl } from '../../../utils/publicAssetUrl.js';

class ProfileController {
  constructor() {
    this.createProfile = this.createProfile.bind(this);
    this.getProfile = this.getProfile.bind(this);
    this.updateProfile = this.updateProfile.bind(this);
    this.getPublicProfile = this.getPublicProfile.bind(this);
    this.deleteProfile = this.deleteProfile.bind(this);
    this.uploadAvatar = this.uploadAvatar.bind(this);
    this.uploadIdentityPhoto = this.uploadIdentityPhoto.bind(this);
    this.handleError = this.handleError.bind(this);
    this.getUserIdOrReject = this.getUserIdOrReject.bind(this);
  }

  async uploadAvatar(req, res) {
    try {
      const profile = req.wantedProfile;
      const lang = req.preferredLanguage || 'en';

      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: lang === 'am' ? 'ምስል አልተመረጠም' : 'No image uploaded',
        });
      }

      // Generate public URL for the avatar
      const filename = req.file.filename;
      const avatarUrl = buildPublicAssetUrl(
        `/uploads/wanted/profiles/${filename}`,
        req,
      );

      // Update profile if it exists (for existing profiles updating their avatar)
      if (profile) {
        profile.avatarUrl = avatarUrl;
        await profile.save();
      }

      res.json({
        success: true,
        message: lang === 'am' ? 'ፎቶ በትክክል ተቀይሯል' : 'Avatar uploaded successfully',
        data: { avatarUrl },
      });
    } catch (error) {
      this.handleError(error, res, req.preferredLanguage);
    }
  }

  async uploadIdentityPhoto(req, res) {
    try {
      const profile = req.wantedProfile;
      const lang = req.preferredLanguage || 'en';

      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: lang === 'am' ? 'ምስል አልተመረጠም' : 'No image uploaded',
        });
      }

      const identityPhotoUrl = buildPublicAssetUrl(
        `/uploads/wanted/profiles/${req.file.filename}`,
        req,
      );

      if (profile) {
        profile.identityPhotoUrl = identityPhotoUrl;
        profile.identityPhotoStatus = 'submitted';
        await profile.save();
      }

      res.json({
        success: true,
        message:
          lang === 'am'
            ? 'የማረጋገጫ ፎቶ ተልኳል'
            : 'Verification photo uploaded successfully',
        data: {
          identityPhotoUrl,
          identityPhotoStatus: profile?.identityPhotoStatus || 'submitted',
        },
      });
    } catch (error) {
      this.handleError(error, res, req.preferredLanguage);
    }
  }

  getUserIdOrReject(req, res) {
    if (!req.user?.id) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return null;
    }
    return req.user.id;
  }
  /**
   * Create a new Wanted profile
   * @route POST /api/wanted/profile
   */
  async createProfile(req, res) {
    try {
      const userId = this.getUserIdOrReject(req, res);
      if (!userId) return;
      const profileData = req.body;
      const preferredLanguage = req.preferredLanguage || 'en';

      // Check if profile already exists
      const existing = await WantedProfile.findOne({ userId });
      if (existing) {
        return res.status(400).json({
          success: false,
          message: getMessage('error', 'profile_exists', preferredLanguage) || 
                   (preferredLanguage === 'am' ? 'መገለጫ አስቀድሞ አለ' : 'Profile already exists'),
        });
      }

      // Create profile
      const profile = await WantedProfile.create({
        userId,
        ...profileData,
        identityPhotoStatus: profileData.identityPhotoUrl ? 'submitted' : profileData.identityPhotoStatus,
      });

      // Calculate initial trust score
      await trustService.calculateTrustScore(profile._id);

      res.status(201).json({
        success: true,
        message: getMessage('success', 'profile_created', preferredLanguage),
        data: profile,
      });
    } catch (error) {
      this.handleError(error, res, req.preferredLanguage);
    }
  }

  /**
   * Get own profile
   * @route GET /api/wanted/profile
   */
  async getProfile(req, res) {
    try {
      const userId = this.getUserIdOrReject(req, res);
      if (!userId) return;
      const profile = req.wantedProfile;

      if (!profile) {
        return res.json({
          success: true,
          data: null,
        });
      }

      // Get additional stats
      const [activePosts, reconnectedPosts, pendingClaims] = await Promise.all([
        WantedPost.countDocuments({ poster: userId, status: 'active' }),
        WantedPost.countDocuments({ poster: userId, status: 'reconnected' }),
        Claim.countDocuments({ 
          post: { $in: await WantedPost.find({ poster: userId }).distinct('_id') },
          status: 'pending' 
        }),
      ]);

      const trustLevel = trustService.getTrustLevel(profile.trustScore);
      const profileObject = profile.toObject();

      res.json({
        success: true,
        data: {
          ...profileObject,
          avatarUrl: buildPublicAssetUrl(profileObject.avatarUrl, req),
          identityPhotoUrl: buildPublicAssetUrl(
            profileObject.identityPhotoUrl,
            req,
          ),
          stats: {
            activePosts,
            reconnectedPosts,
            pendingClaims,
          },
          trustLevel,
        },
      });
    } catch (error) {
      this.handleError(error, res, req.preferredLanguage);
    }
  }

  /**
   * Update profile
   * @route PUT /api/wanted/profile
   */
  async updateProfile(req, res) {
    try {
      const profile = req.wantedProfile;
      const updateData = req.body;
      const preferredLanguage = req.preferredLanguage;

      // Don't allow updating sensitive fields
      delete updateData.userId;
      delete updateData.trustScore;
      delete updateData.verifiedReconnector;
      delete updateData.phoneVerified;
      delete updateData.telegramVerified;
      delete updateData.successfulReconnections;
      delete updateData.identityPhotoStatus;

      Object.assign(profile, updateData);
      if (updateData.identityPhotoUrl) {
        profile.identityPhotoStatus = 'submitted';
      }
      await profile.save();

      // Recalculate trust score
      await trustService.calculateTrustScore(profile._id);

      res.json({
        success: true,
        message: getMessage('success', 'profile_updated', preferredLanguage),
        data: profile,
      });
    } catch (error) {
      this.handleError(error, res, req.preferredLanguage);
    }
  }

  /**
   * Get public profile by user ID
   * @route GET /api/wanted/profile/:userId
   */
  async getPublicProfile(req, res) {
    try {
      const { userId } = req.params;
      const preferredLanguage = req.preferredLanguage;

      const profile = await WantedProfile.findOne({ userId })
        .select('-phoneNumber -telegramId -privacySettings');

      if (!profile) {
        return res.status(404).json({
          success: false,
          message: getMessage('error', 'profile_not_found', preferredLanguage),
        });
      }

      // Check privacy settings
      if (!profile.privacySettings?.showInSearch) {
        return res.status(403).json({
          success: false,
          message: preferredLanguage === 'am' 
            ? 'ይህ መገለጫ የግል ነው' 
            : 'This profile is private',
        });
      }

      // Get public stats
      const [activePosts, reconnectedPosts] = await Promise.all([
        WantedPost.countDocuments({ poster: userId, status: 'active' }),
        WantedPost.countDocuments({ poster: userId, status: 'reconnected' }),
      ]);

      const profileObject = profile.toObject();

      res.json({
        success: true,
        data: {
          ...profileObject,
          avatarUrl: buildPublicAssetUrl(profileObject.avatarUrl, req),
          identityPhotoUrl: buildPublicAssetUrl(
            profileObject.identityPhotoUrl,
            req,
          ),
          stats: { activePosts, reconnectedPosts },
        },
      });
    } catch (error) {
      this.handleError(error, res, req.preferredLanguage);
    }
  }

  /**
   * Delete profile
   * @route DELETE /api/wanted/profile
   */
  async deleteProfile(req, res) {
    try {
      const userId = this.getUserIdOrReject(req, res);
      if (!userId) return;
      const preferredLanguage = req.preferredLanguage;

      // Delete all user's posts
      await WantedPost.deleteMany({ poster: userId });
      
      // Delete all claims by user
      await Claim.deleteMany({ claimant: userId });
      
      // Delete profile
      await WantedProfile.deleteOne({ userId });

      res.json({
        success: true,
        message: preferredLanguage === 'am'
          ? 'መገለጫዎ በተሳካ ሁኔታ ተሰርዟል'
          : 'Your profile has been successfully deleted',
      });
    } catch (error) {
      this.handleError(error, res, req.preferredLanguage);
    }
  }

  handleError(error, res, preferredLanguage = 'en') {
    logger.error('Profile controller error', { error: error.message, stack: error.stack });

    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern)[0];
      return res.status(400).json({
        success: false,
        message: preferredLanguage === 'am'
          ? `ይህ ${field} አስቀድሞ ጥቅም ላይ ውሏል`
          : `This ${field} is already in use`,
      });
    }

    res.status(500).json({
      success: false,
      message: getMessage('error', 'server_error', preferredLanguage),
    });
  }
}

export default new ProfileController();
