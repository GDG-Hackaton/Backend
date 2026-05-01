import postService from '../services/postService.js';
import { getMessage } from '../utils/messages.js';
import { createPostSchema, updatePostSchema } from '../schemas/post.schema.js';
import logger from '../../../utils/logger.js';
import channelService from '../../../services/telegramChannelService.js';

class PostController {
  constructor() {
    this.createPost = this.createPost.bind(this);
    this.getPost = this.getPost.bind(this);
    this.browsePosts = this.browsePosts.bind(this);
    this.getMyPosts = this.getMyPosts.bind(this);
    this.updatePost = this.updatePost.bind(this);
    this.deletePost = this.deletePost.bind(this);
    this.generateShareLink = this.generateShareLink.bind(this);
    this.markReconnected = this.markReconnected.bind(this);
    this.handleError = this.handleError.bind(this);
    this.getUserIdOrReject = this.getUserIdOrReject.bind(this);
  }

  getUserIdOrReject(req, res) {
    if (!req.user?.id) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return null;
    }
    return req.user.id;
  }

  async createPost(req, res) {
    try {
      const userId = this.getUserIdOrReject(req, res);
      if (!userId) return;
      const preferredLanguage = req.preferredLanguage || 'en';
      const validatedData = createPostSchema(preferredLanguage).parse(req.body);
      const post = await postService.createPost(userId, validatedData, preferredLanguage);

        channelService.postNewWantedPost(post, req.wantedProfile).catch(err => {
      logger.warn('Failed to post to channel', { error: err.message });
    });

      return res.status(201).json({
        success: true,
        message: getMessage('success', 'post_created', preferredLanguage),
        data: post,
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage || 'en');
    }
  }

  async getPost(req, res) {
    try {
      const post = await postService.getPostById(req.params.id, req.query.view !== 'false');

      if (!post) {
        return res.status(404).json({
          success: false,
          message: getMessage('error', 'post_not_found', req.preferredLanguage || 'en'),
        });
      }

      return res.json({
        success: true,
        data: post,
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage || 'en');
    }
  }

  async browsePosts(req, res) {
    try {
      const { city, country, year, category, search, page = 1, limit = 30 } = req.query;
      const result = await postService.browsePosts(
        { city, country, year, category, search },
        Number.parseInt(page, 10),
        Number.parseInt(limit, 30),
      );

      return res.json({
        success: true,
        data: result.posts,
        pagination: result.pagination,
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage || 'en');
    }
  }

  async getMyPosts(req, res) {
    try {
      const userId = this.getUserIdOrReject(req, res);
      if (!userId) return;
      const posts = await postService.getUserPosts(userId, req.query.status);

      return res.json({
        success: true,
        data: posts,
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage || 'en');
    }
  }

  async updatePost(req, res) {
    try {
      const userId = this.getUserIdOrReject(req, res);
      if (!userId) return;
      const preferredLanguage = req.preferredLanguage || 'en';
      const validatedData = updatePostSchema(preferredLanguage).parse(req.body);
      const post = await postService.updatePost(req.params.id, userId, validatedData);

      return res.json({
        success: true,
        message: getMessage('success', 'post_updated', preferredLanguage),
        data: post,
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage || 'en');
    }
  }

  async deletePost(req, res) {
    try {
      const userId = this.getUserIdOrReject(req, res);
      if (!userId) return;
      await postService.deletePost(req.params.id, userId);

      return res.json({
        success: true,
        message: getMessage('success', 'post_deleted', req.preferredLanguage || 'en'),
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage || 'en');
    }
  }

  async generateShareLink(req, res) {
    try {
      const shareData = await postService.generateShareLink(req.params.id);

      return res.json({
        success: true,
        data: shareData,
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage || 'en');
    }
  }

  async markReconnected(req, res) {
    try {
      const userId = this.getUserIdOrReject(req, res);
      if (!userId) return;
      const preferredLanguage = req.preferredLanguage || 'en';
      const post = await postService.markAsReconnected(
        req.params.id,
        userId,
        req.body.successStory,
        { userRole: req.user?.role },
      );

       channelService.postReconnection(post, req.body.successStory).catch(err => {
      logger.warn('Failed to post reconnection', { error: err.message });
    });
      return res.json({
        success: true,
        message: getMessage('success', 'reconnection_complete', preferredLanguage),
        data: post,
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage || 'en');
    }
  }

  handleError(error, res, preferredLanguage = 'en') {
    logger.error('Post controller error', { error: error.message, stack: error.stack });

    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        message: getMessage('error', 'validation_error', preferredLanguage),
        errors: error.errors,
      });
    }

    const errorMap = {
      PROFILE_NOT_FOUND: { status: 404, key: 'profile_not_found' },
      POST_NOT_FOUND: { status: 404, key: 'post_not_found' },
      POST_EXPIRED: { status: 400, key: 'post_expired' },
      POST_ALREADY_CLAIMED: { status: 400, key: 'post_already_claimed' },
      INVALID_QUESTIONS: { status: 400, key: 'invalid_questions' },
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
}

export default new PostController();
