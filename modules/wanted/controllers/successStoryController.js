import { WantedPost } from '../models/WantedPost.js';
import { WantedProfile } from '../models/WantedProfile.js';
import { getMessage } from '../utils/messages.js';
import { redis } from '../../../config/redis.js';
import logger from '../../../utils/logger.js';
import successStoryService from '../services/successStoryService.js';

function getMonthRange(offset = 0) {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1);
  return { start, end };
}

class SuccessStoryController {
  constructor() {
    this.getStories = this.getStories.bind(this);
    this.getFeaturedStories = this.getFeaturedStories.bind(this);
    this.getStoryDetail = this.getStoryDetail.bind(this);
    this.shareStory = this.shareStory.bind(this);
    this.likeStory = this.likeStory.bind(this);
    this.addComment = this.addComment.bind(this);
    this.getMyStories = this.getMyStories.bind(this);
    this.getImpactStats = this.getImpactStats.bind(this);
    this.handleError = this.handleError.bind(this);
  }

  async getStories(req, res) {
    try {
      const { page, limit, year, city, category } = req.query;
      const lang = req.preferredLanguage || 'en';
      
      const filters = {};
      if (year) filters.year = year;
      if (city) filters.city = city;
      if (category) filters.category = category;

      const result = await successStoryService.getStories(
        parseInt(page) || 1,
        parseInt(limit) || 12,
        lang,
        filters
      );
      
      res.json({ success: true, ...result });
    } catch (error) {
      this.handleError(error, res);
    }
  }

  async getFeaturedStories(req, res) {
    try {
      const lang = req.preferredLanguage || 'en';
      const stories = await successStoryService.getFeaturedStories(lang);
      res.json({ success: true, data: stories });
    } catch (error) {
      this.handleError(error, res);
    }
  }

  async getStoryDetail(req, res) {
    try {
      const { postId } = req.params;
      const lang = req.preferredLanguage || 'en';
      const story = await successStoryService.getStoryDetail(postId, lang);
      res.json({ success: true, data: story });
    } catch (error) {
      this.handleError(error, res);
    }
  }

  async shareStory(req, res) {
    try {
      const userId = req.user.id;
      const lang = req.preferredLanguage || 'en';
      
      const result = await successStoryService.shareStory(
        userId,
        req.body,
        req.files || []
      );

      res.json({
        success: true,
        message: lang === 'am'
          ? 'የስኬት ታሪክዎ ተጋርቷል! 🎉 ሌሎችን ስላበረታቱ እናመሰግናለን!'
          : 'Your story has been shared! 🎉 Thank you for inspiring others!',
        data: result,
      });
    } catch (error) {
      this.handleError(error, res);
    }
  }

  async likeStory(req, res) {
    try {
      const { postId } = req.params;
      const userId = req.user?.id || req.ip;
      const result = await successStoryService.toggleLike(postId, userId);
      res.json({ success: true, data: result });
    } catch (error) {
      this.handleError(error, res);
    }
  }

  async addComment(req, res) {
    try {
      const { postId } = req.params;
      const userId = req.user.id;
      const { content } = req.body;
      
      if (!content?.trim()) {
        return res.status(400).json({ success: false, message: 'Comment is required' });
      }

      const comment = await successStoryService.addComment(postId, userId, content);
      res.json({ success: true, data: comment });
    } catch (error) {
      this.handleError(error, res);
    }
  }

  async getMyStories(req, res) {
    try {
      const userId = req.user.id;
      const stories = await successStoryService.getUserStories(userId);
      res.json({ success: true, data: stories });
    } catch (error) {
      this.handleError(error, res);
    }
  }

  async getImpactStats(req, res) {
    try {
      const currentMonth = getMonthRange(0);
      const previousMonth = getMonthRange(-1);

      const [
        reunited,
        activeSearches,
        totalPosts,
        countries,
        currentMonthPosts,
        previousMonthPosts,
      ] = await Promise.all([
        WantedPost.countDocuments({ status: 'reconnected' }),
        WantedPost.countDocuments({ status: 'active' }),
        WantedPost.countDocuments(),
        WantedPost.distinct('country', { country: { $exists: true, $nin: ['', null] } }),
        WantedPost.countDocuments({
          createdAt: { $gte: currentMonth.start, $lt: currentMonth.end },
        }),
        WantedPost.countDocuments({
          createdAt: { $gte: previousMonth.start, $lt: previousMonth.end },
        }),
      ]);

      const monthlyGrowth =
        previousMonthPosts > 0
          ? Math.round(((currentMonthPosts - previousMonthPosts) / previousMonthPosts) * 100)
          : currentMonthPosts > 0
            ? 100
            : 0;

      res.json({
        success: true,
        data: {
          reunited,
          activeSearches,
          activePosts: activeSearches,
          countries: countries.length,
          successRate: totalPosts > 0 ? Math.round((reunited / totalPosts) * 100) : 0,
          monthlyGrowth,
        },
      });
    } catch (error) {
      this.handleError(error, res);
    }
  }

  handleError(error, res) {
    logger.error('Success story controller error:', error);
    const status = error.message === 'STORY_NOT_FOUND' ? 404 : 500;
    res.status(status).json({
      success: false,
      message: error.message || 'Server error',
    });
  }
}

export default new SuccessStoryController();
