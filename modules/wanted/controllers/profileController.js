import { WantedProfile } from '../models/WantedProfile.js';
import { WantedPost } from '../models/WantedPost.js';
import { Claim } from '../models/Claim.js';
import trustService from '../services/trustService.js';
import { getMessage } from '../utils/messages.js';

class ProfileController {
  /**
   * Create a new Wanted profile
   * @route POST /api/falagiye/profile
   */
  async createProfile(req, res) {
    try {
      const userId = req.user.id;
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
   * @route GET /api/falagiye/profile
   */
  async getProfile(req, res) {
    try {
      const profile = req.wantedProfile;

      if (!profile) {
        return res.json({
          success: true,
          data: null,
        });
      }

      // Get additional stats
      const [activePosts, reconnectedPosts, pendingClaims] = await Promise.all([
        WantedPost.countDocuments({ poster: req.user.id, status: 'active' }),
        WantedPost.countDocuments({ poster: req.user.id, status: 'reconnected' }),
        Claim.countDocuments({ 
          post: { $in: await WantedPost.find({ poster: req.user.id }).distinct('_id') },
          status: 'pending' 
        }),
      ]);

      const trustLevel = trustService.getTrustLevel(profile.trustScore);

      res.json({
        success: true,
        data: {
          ...profile.toObject(),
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
   * @route PUT /api/falagiye/profile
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

      Object.assign(profile, updateData);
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
   * @route GET /api/falagiye/profile/:userId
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

      res.json({
        success: true,
        data: {
          ...profile.toObject(),
          stats: { activePosts, reconnectedPosts },
        },
      });
    } catch (error) {
      this.handleError(error, res, req.preferredLanguage);
    }
  }

  /**
   * Delete profile
   * @route DELETE /api/falagiye/profile
   */
  async deleteProfile(req, res) {
    try {
      const userId = req.user.id;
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
    console.error('Profile Controller Error:', error);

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
