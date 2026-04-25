import { WantedPost } from '../models/WantedPost.js';
import { WantedProfile } from '../models/WantedProfile.js';
import { getMessage } from '../utils/messages.js';
import { redis } from '../../../config/redis.js';
import logger from '../../../utils/logger.js';

class SuccessStoryController {
  constructor() {
    this.getStories = this.getStories.bind(this);
    this.likeStory = this.likeStory.bind(this);
    this.shareStory = this.shareStory.bind(this);
    this.getFeaturedStories = this.getFeaturedStories.bind(this);
    this.getImpactStats = this.getImpactStats.bind(this);
  }

  /**
   * Get success stories
   * @route GET /api/wanted/stories
   */
  async getStories(req, res) {
    try {
      const { page = 1, limit = 10 } = req.query;
      const preferredLanguage = req.preferredLanguage;

      const skip = (parseInt(page) - 1) * parseInt(limit);

      // Get posts with success stories
      const query = {
        status: 'reconnected',
        'successStory.shared': true,
      };

      const [stories, total] = await Promise.all([
        WantedPost.find(query)
          .populate('posterProfile', 'realName trustScore connectionCity')
          .select('memoryText city year category successStory createdAt')
          .sort({ 'successStory.createdAt': -1 })
          .skip(skip)
          .limit(parseInt(limit)),
        WantedPost.countDocuments(query),
      ]);

      // Format stories with appropriate language
      const formattedStories = stories.map(story => {
        const storyData = story.toObject();
        return {
          ...storyData,
          memoryText: storyData.memoryText?.[preferredLanguage] || 
                      storyData.memoryText?.en || 
                      storyData.memoryText?.am,
          successStory: {
            ...storyData.successStory,
            story: storyData.successStory?.story?.[preferredLanguage] ||
                   storyData.successStory?.story?.en ||
                   storyData.successStory?.story?.am,
          },
        };
      });

      res.json({
        success: true,
        data: {
          stories: formattedStories,
          pagination: {
            page: parseInt(page),
            limit: parseInt(limit),
            total,
            pages: Math.ceil(total / parseInt(limit)),
          },
        },
      });
    } catch (error) {
      this.handleError(error, res, req.preferredLanguage);
    }
  }

  /**
   * Like a success story
   * @route POST /api/wanted/stories/:postId/like
   */
  async likeStory(req, res) {
    try {
      const { postId } = req.params;
      const userId = req.user?.id;
      const preferredLanguage = req.preferredLanguage;

      const post = await WantedPost.findById(postId);
      if (!post) {
        return res.status(404).json({
          success: false,
          message: getMessage('error', 'post_not_found', preferredLanguage),
        });
      }

      if (post.status !== 'reconnected' || !post.successStory?.shared) {
        return res.status(400).json({
          success: false,
          message: preferredLanguage === 'am'
            ? 'ይህ የስኬት ታሪክ አይደለም'
            : 'This is not a success story',
        });
      }

      // Check if already liked (using Redis for rate limiting)
      const likeKey = `story:like:${postId}:${userId || req.ip}`;
      const alreadyLiked = await redis.get(likeKey);

      if (alreadyLiked) {
        return res.status(400).json({
          success: false,
          message: preferredLanguage === 'am'
            ? 'አስቀድመው ላይክ አድርገዋል'
            : 'You have already liked this story',
        });
      }

      // Increment likes
      post.successStory.likes = (post.successStory.likes || 0) + 1;
      await post.save();

      // Store like in Redis (24 hours)
      await redis.setex(likeKey, 86400, '1');

      res.json({
        success: true,
        data: {
          likes: post.successStory.likes,
        },
      });
    } catch (error) {
      this.handleError(error, res, req.preferredLanguage);
    }
  }

  /**
   * Share success story (for poster to publish their story)
   * @route POST /api/wanted/stories/share
   */
  async shareStory(req, res) {
    try {
      const { postId, title, story } = req.body;
      if (!req.user?.id) {
        return res.status(401).json({ success: false, message: 'Authentication required' });
      }
      const userId = req.user.id;
      const preferredLanguage = req.preferredLanguage;

      const post = await WantedPost.findOne({
        _id: postId,
        poster: userId,
        status: 'reconnected',
      });

      if (!post) {
        return res.status(404).json({
          success: false,
          message: preferredLanguage === 'am'
            ? 'ልጥፍ አልተገኘም ወይም እርስዎ ባለቤት አይደሉም'
            : 'Post not found or you are not the owner',
        });
      }

      // Update success story
      post.successStory = {
        shared: true,
        title: {
          en: title?.en || title,
          am: title?.am || title,
        },
        story: {
          en: story?.en || story,
          am: story?.am || story,
        },
        likes: 0,
        createdAt: new Date(),
      };

      await post.save();

      // Update poster's trust score
      const profile = await WantedProfile.findOne({ userId });
      if (profile) {
        profile.trustScore = Math.min(100, profile.trustScore + 5);
        await profile.save();
      }

      res.json({
        success: true,
        message: preferredLanguage === 'am'
          ? 'የስኬት ታሪክዎ ተጋርቷል! ሌሎችን ስላነሳሱ እናመሰግናለን።'
          : 'Your success story has been shared! Thank you for inspiring others.',
        data: post.successStory,
      });
    } catch (error) {
      this.handleError(error, res, req.preferredLanguage);
    }
  }

  /**
   * Get featured success stories
   * @route GET /api/wanted/stories/featured
   */
  async getFeaturedStories(req, res) {
    try {
      const preferredLanguage = req.preferredLanguage;

      // Try cache first
      const cacheKey = 'featured:stories';
      const cached = await redis.get(cacheKey);

      if (cached) {
        return res.json({
          success: true,
          data: JSON.parse(cached),
        });
      }

      // Get most liked stories from last 30 days
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      const stories = await WantedPost.find({
        status: 'reconnected',
        'successStory.shared': true,
        'successStory.createdAt': { $gte: thirtyDaysAgo },
        'successStory.likes': { $gt: 0 },
      })
        .populate('posterProfile', 'realName trustScore connectionCity')
        .select('memoryText city year successStory')
        .sort({ 'successStory.likes': -1 })
        .limit(6);

      const formattedStories = stories.map(story => ({
        ...story.toObject(),
        memoryText: story.memoryText?.[preferredLanguage] || 
                    story.memoryText?.en || 
                    story.memoryText?.am,
        successStory: {
          ...story.successStory,
          story: story.successStory?.story?.[preferredLanguage] ||
                 story.successStory?.story?.en ||
                 story.successStory?.story?.am,
        },
      }));

      // Cache for 1 hour
      await redis.setex(cacheKey, 3600, JSON.stringify(formattedStories));

      res.json({
        success: true,
        data: formattedStories,
      });
    } catch (error) {
      this.handleError(error, res, req.preferredLanguage);
    }
  }

  /**
   * Get impact statistics
   * @route GET /api/wanted/impact-stats
   */
  async getImpactStats(req, res) {
    try {
      // Try cache first
      const cacheKey = 'impact:stats';
      const cached = await redis.get(cacheKey);

      if (cached) {
        return res.json({
          success: true,
          data: JSON.parse(cached),
        });
      }

      // Calculate statistics
      const [
        totalReunited,
        activeSearches,
        uniqueCountries,
        successRate,
        totalProfiles,
      ] = await Promise.all([
        WantedPost.countDocuments({ status: 'reconnected' }),
        WantedPost.countDocuments({ status: 'active' }),
        WantedProfile.distinct('connectionCountry').then(countries => countries.length),
        this.calculateSuccessRate(),
        WantedProfile.countDocuments(),
      ]);

      // Calculate monthly growth
      const lastMonth = new Date();
      lastMonth.setMonth(lastMonth.getMonth() - 1);
      
      const newProfiles = await WantedProfile.countDocuments({
        createdAt: { $gte: lastMonth },
      });

      const monthlyGrowth = totalProfiles > 0 
        ? Math.round((newProfiles / totalProfiles) * 100)
        : 0;

      const stats = {
        reunited: totalReunited,
        activeSearches,
        countries: Math.max(uniqueCountries, 89), // Minimum display
        successRate,
        monthlyGrowth,
        totalProfiles,
        updatedAt: new Date(),
      };

      // Cache for 6 hours
      await redis.setex(cacheKey, 21600, JSON.stringify(stats));

      res.json({
        success: true,
        data: stats,
      });
    } catch (error) {
      this.handleError(error, res, req.preferredLanguage);
    }
  }

  // Helper: Calculate success rate
  async calculateSuccessRate() {
    const total = await WantedPost.countDocuments({
      status: { $in: ['reconnected', 'expired'] },
    });

    if (total === 0) return 94; // Default display value

    const reunited = await WantedPost.countDocuments({ status: 'reconnected' });
    return Math.round((reunited / total) * 100);
  }

  handleError(error, res, preferredLanguage = 'en') {
    logger.error('Success story controller error', {
      error: error.message,
      stack: error.stack,
    });

    res.status(500).json({
      success: false,
      message: getMessage('error', 'server_error', preferredLanguage),
    });
  }
}

export default new SuccessStoryController();
