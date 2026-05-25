import { WantedPost } from '../models/WantedPost.js';
import { WantedProfile } from '../models/WantedProfile.js';
import { redis } from '../../../config/redis.js';
import logger from '../../../utils/logger.js';
import { env } from '../../../config/env.js';
import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import { buildPublicAssetUrl } from '../../../utils/publicAssetUrl.js';

class SuccessStoryService {
  normalizePhoto(photo) {
    if (!photo || typeof photo !== 'object') return photo;
    return {
      ...photo,
      url: buildPublicAssetUrl(photo.url),
      thumbnailUrl: buildPublicAssetUrl(photo.thumbnailUrl),
    };
  }

  normalizePosterProfile(profile = {}) {
    if (!profile || typeof profile !== 'object') return profile;
    return {
      ...profile,
      avatarUrl: buildPublicAssetUrl(profile.avatarUrl),
    };
  }

  normalizeStoryText(input, fallback = '') {
    if (typeof input === 'string') {
      return input.trim();
    }

    if (input && typeof input === 'object') {
      const candidate =
        input.en ||
        input.am ||
        Object.values(input).find((value) => typeof value === 'string' && value.trim());
      return typeof candidate === 'string' ? candidate.trim() : fallback;
    }

    return fallback;
  }

  getLocalizedText(fieldValue, language = 'en') {
    if (!fieldValue) return '';
    if (typeof fieldValue === 'string') return fieldValue;
    if (typeof fieldValue === 'object') {
      return fieldValue[language] || fieldValue.en || fieldValue.am || '';
    }
    return '';
  }

  /**
   * Share a success story with images
   */
  async shareStory(userId, data, files = []) {
    const { postId, title, story } = data;

    // Find the post
    const post = await WantedPost.findById(postId);
    if (!post) throw new Error('POST_NOT_FOUND');

    // Verify user is the post owner
    if (post.poster.toString() !== userId.toString()) {
      throw new Error('UNAUTHORIZED');
    }

    // Verify post is reconnected
    if (post.status !== 'reconnected') {
      throw new Error('POST_NOT_RECONNECTED');
    }

    // Process uploaded images
    const photos = await this.processUploadedImages(files, userId, postId);

    // Create or update success story
    post.successStory = {
      shared: true,
      title: this.normalizeStoryText(title, post.successStory?.title || ''),
      story: this.normalizeStoryText(story, post.successStory?.story || ''),
      photos,
      likes: post.successStory?.likes || 0,
      likedBy: post.successStory?.likedBy || [],
      comments: post.successStory?.comments || [],
      createdAt: post.successStory?.createdAt || new Date(),
      updatedAt: new Date(),
    };

    await post.save();

    // Update trust score
    await this.updatePosterTrust(post.posterProfile);

    // Clear caches
    await this.clearCache();

    return post.successStory;
  }

  /**
   * Process uploaded images
   */
  async processUploadedImages(files, userId, postId) {
    if (!files || files.length === 0) return [];

    const uploadDir = path.join(env.UPLOAD_PATH, 'stories', postId);
    await fs.mkdir(uploadDir, { recursive: true });

    const photos = [];

    for (const file of files) {
      const filename = `story-${Date.now()}-${Math.random().toString(36).substr(2, 9)}.webp`;
      const filepath = path.join(uploadDir, filename);

      // Optimize and convert to WebP
      await sharp(file.path)
        .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85 })
        .toFile(filepath);

      // Clean up temp file
      await fs.unlink(file.path).catch(() => {});

      photos.push({
        url: buildPublicAssetUrl(`/uploads/stories/${postId}/${filename}`),
        thumbnailUrl: buildPublicAssetUrl(`/uploads/stories/${postId}/thumb-${filename}`),
        caption: '',
      });

      // Create thumbnail
      await sharp(filepath)
        .resize(400, 400, { fit: 'cover' })
        .webp({ quality: 70 })
        .toFile(path.join(uploadDir, `thumb-${filename}`));
    }

    return photos;
  }

  /**
   * Get stories with pagination
   */
  async getStories(page = 1, limit = 12, language = 'en', filters = {}) {
    const cacheKey = `stories:${page}:${limit}:${language}:${JSON.stringify(filters)}`;
    
    const cached = await redis.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const skip = (page - 1) * limit;

    const query = {
      status: 'reconnected',
      'successStory.shared': true,
    };

    // Apply filters
    if (filters.year) query.year = parseInt(filters.year);
    if (filters.city) query.city = { $regex: filters.city, $options: 'i' };
    if (filters.category) query.category = filters.category;

    const [stories, total] = await Promise.all([
      WantedPost.find(query)
        .populate('posterProfile', 'realName trustScore connectionCity avatarUrl')
        .select('memoryText city year category successStory createdAt')
        .sort({ 'successStory.createdAt': -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      WantedPost.countDocuments(query),
    ]);

    const formattedStories = stories.map((story) => {
      const normalizedPosterProfile = this.normalizePosterProfile(story.posterProfile);
      const normalizedPhotos = (story.successStory?.photos || []).map((photo) =>
        this.normalizePhoto(photo),
      );
      return {
        _id: story._id,
        postId: story._id,
        title: this.getLocalizedText(story.successStory?.title, language),
        story: this.getLocalizedText(story.successStory?.story, language),
        successStory: {
          title: story.successStory?.title,
          story: story.successStory?.story,
          photos: normalizedPhotos,
          likes: story.successStory?.likes || 0,
          comments: story.successStory?.comments || [],
          createdAt: story.successStory?.createdAt,
        },
        memoryText: story.memoryText,
        excerpt: `${this.getLocalizedText(story.successStory?.story, language).substring(0, 200)}...`,
        photos: normalizedPhotos,
        likes: story.successStory?.likes || 0,
        commentsCount: (story.successStory?.comments || []).length,
        city: story.city,
        year: story.year,
        category: story.category,
        poster: {
          name: normalizedPosterProfile?.realName || 'Anonymous',
          trustScore: normalizedPosterProfile?.trustScore || 0,
          city: normalizedPosterProfile?.connectionCity || '',
          avatar: normalizedPosterProfile?.realName?.[0]?.toUpperCase() || '?',
          avatarUrl: normalizedPosterProfile?.avatarUrl,
        },
        posterProfile: {
          realName: normalizedPosterProfile?.realName || 'Anonymous',
          trustScore: normalizedPosterProfile?.trustScore || 0,
          avatarUrl: normalizedPosterProfile?.avatarUrl,
        },
        createdAt: story.successStory?.createdAt || story.createdAt,
        updatedAt: story.successStory?.updatedAt,
      };
    });

    const result = {
      stories: formattedStories,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / limit),
      },
    };

    await redis.setex(cacheKey, 1800, JSON.stringify(result)); // 30 min cache
    return result;
  }

  /**
   * Get featured stories
   */
  async getFeaturedStories(language = 'en', limit = 6) {
    const cacheKey = `featured:stories:${language}:${limit}`;
    
    const cached = await redis.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const stories = await WantedPost.find({
      status: 'reconnected',
      'successStory.shared': true,
      'successStory.createdAt': { $gte: thirtyDaysAgo },
      'successStory.likes': { $gt: 0 },
    })
      .populate('posterProfile', 'realName trustScore connectionCity avatarUrl')
      .select('memoryText city year category successStory createdAt')
      .sort({ 'successStory.likes': -1 })
      .limit(limit)
      .lean();

    const formatted = stories.map(story => {
      const normalizedPosterProfile = this.normalizePosterProfile(story.posterProfile);
      return {
        _id: story._id,
        title: this.getLocalizedText(story.successStory?.title, language),
        story: this.getLocalizedText(story.successStory?.story, language),
        photos: (story.successStory?.photos || []).map((photo) => this.normalizePhoto(photo)),
        likes: story.successStory?.likes || 0,
        city: story.city,
        year: story.year,
        poster: {
          name: normalizedPosterProfile?.realName,
          avatar: normalizedPosterProfile?.realName?.[0]?.toUpperCase() || '?',
          city: normalizedPosterProfile?.connectionCity,
        },
        createdAt: story.successStory?.createdAt,
      };
    });

    await redis.setex(cacheKey, 3600, JSON.stringify(formatted));
    return formatted;
  }

  /**
   * Get single story detail
   */
  async getStoryDetail(postId, language = 'en') {
    const post = await WantedPost.findById(postId)
      .populate('posterProfile', 'realName trustScore connectionCity successfulReconnections avatarUrl')
      .select('memoryText city year category successStory createdAt');

    if (!post || !post.successStory?.shared) {
      throw new Error('STORY_NOT_FOUND');
    }

    const normalizedPosterProfile = this.normalizePosterProfile(
      post.posterProfile?.toObject ? post.posterProfile.toObject() : post.posterProfile,
    );

    return {
      _id: post._id,
      title: this.getLocalizedText(post.successStory.title, language),
      story: this.getLocalizedText(post.successStory.story, language),
      photos: (post.successStory.photos || []).map((photo) => this.normalizePhoto(photo)),
      likes: post.successStory.likes || 0,
      comments: post.successStory.comments || [],
      city: post.city,
      year: post.year,
      category: post.category,
      poster: {
        name: normalizedPosterProfile?.realName,
        trustScore: normalizedPosterProfile?.trustScore,
        city: normalizedPosterProfile?.connectionCity,
        reconnections: normalizedPosterProfile?.successfulReconnections || 0,
        avatarUrl: normalizedPosterProfile?.avatarUrl,
      },
      createdAt: post.successStory.createdAt,
    };
  }

  /**
   * Toggle like
   */
  async toggleLike(postId, userId) {
    const post = await WantedPost.findById(postId);
    if (!post?.successStory?.shared) throw new Error('STORY_NOT_FOUND');

    const likedBy = post.successStory.likedBy || [];
    const userIdStr = userId.toString();
    const alreadyLiked = likedBy.some(id => id.toString() === userIdStr);

    if (alreadyLiked) {
      post.successStory.likedBy = likedBy.filter(id => id.toString() !== userIdStr);
      post.successStory.likes = Math.max(0, post.successStory.likes - 1);
    } else {
      post.successStory.likedBy.push(userId);
      post.successStory.likes = post.successStory.likes + 1;
    }

    await post.save();
    await this.clearCache();

    return {
      likes: post.successStory.likes,
      isLiked: !alreadyLiked,
    };
  }

  /**
   * Add comment
   */
  async addComment(postId, userId, content) {
    const post = await WantedPost.findById(postId);
    if (!post?.successStory?.shared) throw new Error('STORY_NOT_FOUND');

    const profile = await WantedProfile.findOne({ userId });
    
    const comment = {
      _id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      user: userId,
      userName: profile?.realName || 'Anonymous',
      userAvatar: profile?.realName?.[0]?.toUpperCase() || '?',
      content: content.trim(),
      createdAt: new Date(),
    };

    post.successStory.comments = [...(post.successStory.comments || []), comment];
    await post.save();

    return comment;
  }

  async getUserStories(userId) {
    const posts = await WantedPost.find({
      poster: userId,
      status: 'reconnected',
      'successStory.shared': true,
    })
      .populate('posterProfile', 'realName trustScore connectionCity avatarUrl')
      .sort({ 'successStory.createdAt': -1 })
      .lean();

    return posts.map((post) => {
      const normalizedPosterProfile = this.normalizePosterProfile(post.posterProfile);
      return {
        _id: post._id,
        postId: post._id,
        title: post.successStory?.title || {},
        story: post.successStory?.story || {},
        city: post.city,
        year: post.year,
        category: post.category,
        likes: post.successStory?.likes || 0,
        comments: post.successStory?.comments || [],
        photos: (post.successStory?.photos || []).map((photo) => this.normalizePhoto(photo)),
        createdAt: post.successStory?.createdAt || post.createdAt,
        poster: {
          name: normalizedPosterProfile?.realName || 'Anonymous',
          trustScore: normalizedPosterProfile?.trustScore || 0,
          city: normalizedPosterProfile?.connectionCity || '',
          avatarUrl: normalizedPosterProfile?.avatarUrl,
        },
      };
    });
  }

  async updatePosterTrust(posterProfileId) {
    const profile = await WantedProfile.findById(posterProfileId);
    if (profile) {
      profile.trustScore = Math.min(100, profile.trustScore + 10);
      profile.successfulReconnections = (profile.successfulReconnections || 0) + 1;
      await profile.save();
    }
  }

  async clearCache() {
    const keys = await redis.keys('stories:*');
    const featuredKeys = await redis.keys('featured:stories:*');
    if (keys.length) await redis.del(keys);
    if (featuredKeys.length) await redis.del(featuredKeys);
  }
}


export default new SuccessStoryService();
