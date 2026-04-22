import bcrypt from 'bcrypt';
import { WantedPost, WantedProfile } from '../index.js';
import { redis } from '../../../config/redis.js';
import { env } from '../../../config/env.js';

class PostService {
  async createPost(userId, postData) {
    const profile = await WantedProfile.findOne({ userId });

    if (!profile) {
      throw new Error('PROFILE_NOT_FOUND');
    }

    const secretQuestions = await Promise.all(
      postData.secretQuestions.map(async (question) => ({
        ...question,
        answerHash: await bcrypt.hash(question.answer.toLowerCase().trim(), env.BCRYPT_ROUNDS),
        answer: undefined,
      })),
    );

    const post = await WantedPost.create({
      ...postData,
      secretQuestions,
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

    return {
      posts,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    };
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

    delete updateData.secretQuestions;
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

  async markAsReconnected(postId, userId, successStory = null) {
    const post = await WantedPost.findById(postId);

    if (!post) {
      throw new Error('POST_NOT_FOUND');
    }

    if (post.poster.toString() !== userId.toString()) {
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
