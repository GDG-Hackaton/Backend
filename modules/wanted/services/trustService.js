import { WantedProfile } from '../models/WantedProfile.js';
import { WantedPost } from '../models/WantedPost.js';
import { Claim } from '../models/Claim.js';
import { redis } from '../../../config/redis.js';

class TrustService {
  // Calculate trust score for a profile
  async calculateTrustScore(profileId) {
    const profile = await WantedProfile.findById(profileId);
    if (!profile) {
      throw new Error('PROFILE_NOT_FOUND');
    }
    
    let score = 50; // Base score
    
    // Phone verification (+10)
    if (profile.phoneVerified) {
      score += 10;
    }
    
    // Telegram verification (+5)
    if (profile.telegramVerified) {
      score += 5;
    }
    
    // Profile completeness (+5)
    if (this.isProfileComplete(profile)) {
      score += 5;
    }
    
    // Successful reconnections (+10 each, max +30)
    const successfulReconnections = profile.successfulReconnections || 0;
    score += Math.min(successfulReconnections * 10, 30);
    
    // Account age (+1 per month, max +10)
    const accountAgeMonths = this.getAccountAgeInMonths(profile.createdAt);
    score += Math.min(accountAgeMonths, 10);
    
    // Activity level (+5 if active in last 30 days)
    if (this.isRecentlyActive(profile.lastActive)) {
      score += 5;
    }
    
    // Claim response rate (posters only)
    const responseRate = await this.getClaimResponseRate(profile.userId);
    if (responseRate > 0) {
      score += Math.floor(responseRate * 5); // Up to +5
    }
    
    // Cap at 100
    score = Math.min(score, 100);
    
    // Update profile
    profile.trustScore = score;
    profile.verifiedReconnector = score >= 80;
    await profile.save();
    
    // Cache trust score
    await redis.setex(`wanted:trust:${profile.userId}`, 3600, score);
    
    return score;
  }
  
  // Check if profile is complete
  isProfileComplete(profile) {
    return !!(
      profile.realName &&
      profile.connectionCity &&
      (profile.phoneNumber || profile.telegramId)
    );
  }
  
  // Calculate account age in months
  getAccountAgeInMonths(createdAt) {
    const now = new Date();
    const created = new Date(createdAt);
    const months = (now.getFullYear() - created.getFullYear()) * 12 +
                   (now.getMonth() - created.getMonth());
    return Math.max(0, months);
  }
  
  // Check if user was recently active
  isRecentlyActive(lastActive) {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    return new Date(lastActive) > thirtyDaysAgo;
  }
  
  // Get claim response rate for poster
  async getClaimResponseRate(userId) {
    try {
      const posts = await WantedPost.find({ poster: userId });
      if (posts.length === 0) return 0;
      
      const postIds = posts.map(p => p._id);
      
      const [totalClaims, respondedClaims] = await Promise.all([
        Claim.countDocuments({ post: { $in: postIds } }),
        Claim.countDocuments({
          post: { $in: postIds },
          status: { $in: ['approved', 'rejected'] },
        }),
      ]);
      
      if (totalClaims === 0) return 0;
      
      return respondedClaims / totalClaims;
    } catch (error) {
      return 0;
    }
  }
  
  // Get trust score for display
  async getTrustScore(userId) {
    // Try cache first
    const cached = await redis.get(`wanted:trust:${userId}`);
    if (cached) {
      return parseInt(cached);
    }
    
    const profile = await WantedProfile.findOne({ userId });
    if (!profile) {
      return 0;
    }
    
    return profile.trustScore;
  }
  
  // Get trust level description
  getTrustLevel(score) {
    if (score >= 80) return { level: 'verified', label: { en: 'Verified Reconnector', am: 'የተረጋገጠ አገናኝ' } };
    if (score >= 60) return { level: 'trusted', label: { en: 'Trusted', am: 'የታመነ' } };
    if (score >= 40) return { level: 'standard', label: { en: 'Standard', am: 'መደበኛ' } };
    return { level: 'new', label: { en: 'New', am: 'አዲስ' } };
  }
  
  // Record successful reconnection
  async recordSuccessfulReconnection(userId) {
    const profile = await WantedProfile.findOne({ userId });
    if (profile) {
      profile.successfulReconnections += 1;
      await profile.save();
      await this.calculateTrustScore(profile._id);
    }
  }
  
  // Verify phone number
  async verifyPhoneNumber(userId) {
    const profile = await WantedProfile.findOne({ userId });
    if (profile) {
      profile.phoneVerified = true;
      await profile.save();
      await this.calculateTrustScore(profile._id);
    }
  }
  
  // Verify Telegram
  async verifyTelegram(userId) {
    const profile = await WantedProfile.findOne({ userId });
    if (profile) {
      profile.telegramVerified = true;
      await profile.save();
      await this.calculateTrustScore(profile._id);
    }
  }
  
  // Get top trusted users (for inspiration/showcase)
  async getTopTrustedUsers(limit = 10) {
    return await WantedProfile.find({
      trustScore: { $gte: 80 },
      'privacySettings.showInSearch': true,
    })
      .select('realName trustScore successfulReconnections connectionCity')
      .sort({ trustScore: -1, successfulReconnections: -1 })
      .limit(limit);
  }
}

export default new TrustService();
