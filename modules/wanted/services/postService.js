import bcrypt from 'bcrypt';
import { WantedPost } from '../models/WantedPost.js';
import { WantedProfile } from '../models/WantedProfile.js';
import { redis } from '../../../config/redis.js';
import { env } from '../../../config/env.js';

class PostService {
  buildBrowseCacheKey(filters = {}, page = 1, limit = 20) {
    const normalizedFilters = Object.keys(filters || {})
      .sort()
      .reduce((acc, key) => {
        const value = filters[key];
        if (value === undefined || value === null || value === "") return acc;
        acc[key] = value;
        return acc;
      }, {});

    return `wanted:posts:browse:${page}:${limit}:${JSON.stringify(normalizedFilters)}`;
  }

  async createPost(userId, postData) {
    const profile = await WantedProfile.findOne({ userId });

    if (!profile) {
      throw new Error('PROFILE_NOT_FOUND');
    }
    const post = await WantedPost.create({
      ...postData,
      poster: userId,
      posterProfile: profile._id,
      status: 'active',
    });

    await redis.setex(`wanted:post:${post._id}`, 3600, JSON.stringify(post.toObject()));
    return post;
  }

  async getPostById(postId, incrementView = false) {
    const cached = await redis.get(`wanted:post:${postId}`);

    if (cached && !incrementView) {
      return JSON.parse(cached);
    }

    const post = await WantedPost.findById(postId).populate(
      'posterProfile',
      'realName displayName trustScore verifiedReconnector',
    );

    if (!post) {
      return null;
    }

    await post.checkExpiration();

    if (incrementView) {
      await post.incrementView();
    }

    await redis.setex(`wanted:post:${postId}`, 3600, JSON.stringify(post.toObject()));
    return post;
  }

  async browsePosts(filters = {}, page = 1, limit = 20) {
    const query = { status: 'active' };

    const cacheKey = this.buildBrowseCacheKey(filters, page, limit);
    const cached = await redis.get(cacheKey).catch(() => null);
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch {
        // ignore cache parse errors
      }
    }

    if (filters.city) {
      query.city = { $regex: filters.city, $options: 'i' };
    }

    if (filters.country) {
      query.country = { $regex: filters.country, $options: 'i' };
    }

    if (filters.year) {
      query.year = Number.parseInt(filters.year, 10);
    }

    if (filters.category) {
      query.category = filters.category;
    }

    if (filters.search) {
      query.$text = { $search: filters.search };
    }

    const skip = (page - 1) * limit;

    const [posts, total] = await Promise.all([
      WantedPost.find(query)
        .populate('posterProfile', 'realName trustScore verifiedReconnector')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      WantedPost.countDocuments(query),
    ]);

    const result = {
      posts,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    };

    // Short TTL: protects DB during spikes but stays fresh.
    await redis.setex(cacheKey, 30, JSON.stringify(result)).catch(() => undefined);

    return result;
  }

  async getUserPosts(userId, status = null) {
    const query = { poster: userId };

    if (status) {
      query.status = status;
    }

    return WantedPost.find(query).populate('approvedClaimants', 'realName').sort({ createdAt: -1 });
  }

  async updatePost(postId, userId, updateData) {
    const post = await WantedPost.findOne({
      _id: postId,
      poster: userId,
    });

    if (!post) {
      throw new Error('POST_NOT_FOUND');
    }

    delete updateData.status;
    delete updateData.approvedClaimants;

    Object.assign(post, updateData);
    await post.save();
    await redis.del(`wanted:post:${postId}`);

    return post;
  }

  async deletePost(postId, userId) {
    const result = await WantedPost.deleteOne({
      _id: postId,
      poster: userId,
    });

    if (result.deletedCount === 0) {
      throw new Error('POST_NOT_FOUND');
    }

    await redis.del(`wanted:post:${postId}`);
    return true;
  }

  async generateShareLink(postId) {
    const post = await WantedPost.findById(postId);

    if (!post) {
      throw new Error('POST_NOT_FOUND');
    }

    post.shareCount += 1;
    await post.save();
    await redis.del(`wanted:post:${postId}`);

    return {
      url: `${env.FRONTEND_URL}/wanted/post/${postId}`,
      title: post.memoryText?.en || post.memoryText?.am || 'Falagiye Post',
    };
  }

  async markAsReconnected(postId, userId, successStory = null, options = {}) {
    const post = await WantedPost.findById(postId);

    if (!post) {
      throw new Error('POST_NOT_FOUND');
    }

    const normalizedRole = String(options.userRole || '').trim().toLowerCase();
    const canManageReconnect = ['admin', 'coordinator'].includes(normalizedRole);
    if (!canManageReconnect && post.poster.toString() !== userId.toString()) {
      throw new Error('UNAUTHORIZED');
    }

    post.status = 'reconnected';

    if (successStory) {
      post.successStory = {
        shared: true,
        ...successStory,
        createdAt: new Date(),
      };
    }

    await post.save();

    const profile = await WantedProfile.findById(post.posterProfile);

    if (profile) {
      profile.successfulReconnections += 1;
      profile.calculateTrustScore();
      await profile.save();
    }

    await redis.del(`wanted:post:${postId}`);
    return post;
  }
}

export default new PostService();
