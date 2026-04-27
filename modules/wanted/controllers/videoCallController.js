import crypto from 'crypto';
import { ChatRoom } from '../models/ChatRoom.js';
import { Message } from '../models/Message.js';
import { getMessage } from '../utils/messages.js';
import { env } from '../../../config/env.js';
import logger from '../../../utils/logger.js';

class VideoCallController {
  constructor() {
    this.generateToken = this.generateToken.bind(this);
    this.endCall = this.endCall.bind(this);
    this.webhookHandler = this.webhookHandler.bind(this);
    this.getCallHistory = this.getCallHistory.bind(this);
    this.generateZegoToken = this.generateZegoToken.bind(this);
    this.verifyWebhookSignature = this.verifyWebhookSignature.bind(this);
    this.handleRoomDestroy = this.handleRoomDestroy.bind(this);
    this.handleUserJoin = this.handleUserJoin.bind(this);
    this.formatDuration = this.formatDuration.bind(this);
    this.handleError = this.handleError.bind(this);
    this.getUserIdOrReject = this.getUserIdOrReject.bind(this);
  }

  getUserIdOrReject(req, res) {
    if (!req.user?.id) {
      res.status(401).json({
        success: false,
        message: 'Authentication required',
      });
      return null;
    }

    return req.user.id;
  }

  // Generate token for initiating a video call
  async generateToken(req, res) {
    try {
      const { roomId } = req.params;
      const userId = this.getUserIdOrReject(req, res);
      if (!userId) return;
      const preferredLanguage = req.preferredLanguage || 'en';
      
      // Validate roomId format
      if (!roomId || !roomId.match(/^[0-9a-fA-F]{24}$/)) {
        return res.status(400).json({
          success: false,
          message: getMessage('error', 'invalid_room_id', preferredLanguage) || 'Invalid room ID',
        });
      }

      const chatRoom = await ChatRoom.findById(roomId);

      if (!chatRoom) {
        return res.status(404).json({
          success: false,
          message: getMessage('error', 'chat_not_found', preferredLanguage),
        });
      }

      // Check if user is an active participant
      const isParticipant = chatRoom.participants.some(
        (participant) => participant.user.toString() === userId.toString() && !participant.hasLeft,
      );

      if (!isParticipant) {
        return res.status(403).json({
          success: false,
          message: getMessage('error', 'chat_not_authorized', preferredLanguage),
        });
      }

      // Check if video calls are enabled
      if (!env.ENABLE_VIDEO_CALLS) {
        return res.status(503).json({
          success: false,
          message: getMessage('error', 'video_call_not_available', preferredLanguage),
        });
      }

      // Validate ZegoCloud configuration
      if (!env.ZEGOCLOUD_APP_ID || !env.ZEGOCLOUD_SERVER_SECRET) {
        logger.error('ZegoCloud configuration missing');
        throw new Error('ZEGOCLOUD_CONFIG_MISSING');
      }

      // Check if there's already an active call
      const activeCall = chatRoom.videoCalls.find(call => !call.endedAt);
      if (activeCall) {
        // Return the existing call's token instead of creating a new one
        const token = this.generateZegoToken(
          env.ZEGOCLOUD_APP_ID,
          env.ZEGOCLOUD_SERVER_SECRET,
          activeCall.roomId,
          userId,
        );

        return res.json({
          success: true,
          data: {
            roomId: activeCall.roomId,
            token,
            appId: env.ZEGOCLOUD_APP_ID,
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          },
        });
      }

      // Create unique video call room ID
      const videoCallRoomId = `vc_${roomId}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

      const videoCall = {
        roomId: videoCallRoomId,
        startedBy: userId,
        startedAt: new Date(),
        participants: [userId],
      };

      // Generate ZegoCloud token
      const token = this.generateZegoToken(
        env.ZEGOCLOUD_APP_ID,
        env.ZEGOCLOUD_SERVER_SECRET,
        videoCallRoomId,
        userId,
      );

      // Save video call to chat room
      chatRoom.videoCalls.push(videoCall);
      await chatRoom.save();

      // Create system message for call start
      await Message.create({
        chatRoom: roomId,
        sender: userId,
        type: 'system',
        content: preferredLanguage === 'am' ? 'የቪድዮ ጥሪ ተጀምሯል' : 'Video call started',
        metadata: {
          systemAction: 'call_started',
          callId: videoCallRoomId,
        },
      });

      logger.info('Video call token generated', { 
        roomId, 
        videoCallRoomId, 
        userId 
      });

      return res.json({
        success: true,
        data: {
          roomId: videoCallRoomId,
          token,
          appId: env.ZEGOCLOUD_APP_ID,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage || 'en');
    }
  }

  // End a video call
  async endCall(req, res) {
    try {
      const { roomId } = req.params;
      const { callId, duration } = req.body;
      const userId = this.getUserIdOrReject(req, res);
      if (!userId) return;
      const preferredLanguage = req.preferredLanguage || 'en';

      // Validate inputs
      if (!callId || typeof callId !== 'string') {
        return res.status(400).json({
          success: false,
          message: 'Invalid call ID',
        });
      }

      const chatRoom = await ChatRoom.findById(roomId);

      if (!chatRoom) {
        return res.status(404).json({
          success: false,
          message: getMessage('error', 'chat_not_found', preferredLanguage),
        });
      }

      // Check if user is participant
      const isParticipant = chatRoom.participants.some(
        (participant) => participant.user.toString() === userId.toString() && !participant.hasLeft,
      );

      if (!isParticipant) {
        return res.status(403).json({
          success: false,
          message: getMessage('error', 'chat_not_authorized', preferredLanguage),
        });
      }

      // Find and update the video call
      const videoCall = chatRoom.videoCalls.find((entry) => entry.roomId === callId);

      if (videoCall && !videoCall.endedAt) {
        videoCall.endedAt = new Date();
        videoCall.duration = duration || 0;
        
        // Ensure the user is added to participants
        if (!videoCall.participants.includes(userId)) {
          videoCall.participants.push(userId);
        }
        
        await chatRoom.save();

        // Create system message for call end
        await Message.create({
          chatRoom: roomId,
          sender: userId,
          type: 'system',
          content:
            preferredLanguage === 'am'
              ? `የቪድዮ ጥሪ አብቅቷል (${this.formatDuration(duration)})`
              : `Video call ended (${this.formatDuration(duration)})`,
          metadata: {
            systemAction: 'call_ended',
            callId,
            duration: duration || 0,
          },
        });

        logger.info('Video call ended', { roomId, callId, userId, duration });
      }

      return res.json({
        success: true,
        message: 'Call ended successfully',
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage || 'en');
    }
  }

  // Handle ZegoCloud webhooks
  async webhookHandler(req, res) {
    try {
      const { event, room_id: roomId, user_id: userId, timestamp, duration } = req.body;
      const signature = req.headers['x-zego-signature'];

      // Verify webhook signature
      if (!this.verifyWebhookSignature(req.body, signature)) {
        logger.warn('Invalid webhook signature', { roomId, event });
        return res.status(401).json({ error: 'Invalid signature' });
      }

      logger.info('ZEGOCLOUD webhook received', { event, roomId, userId, timestamp });

      switch (event) {
        case 'room_destroy':
          await this.handleRoomDestroy(roomId, duration);
          break;
        case 'user_join':
          await this.handleUserJoin(roomId, userId);
          break;
        case 'user_leave':
          // Optional: Handle user leaving but not destroying the room
          break;
        default:
          logger.info('Unhandled webhook event', { event });
          break;
      }

      return res.json({ success: true });
    } catch (error) {
      logger.error('Video call webhook error', { error: error.message, stack: error.stack });
      return res.status(500).json({ error: 'Internal server error' });
    }
  }

  // Get call history for a chat room
  async getCallHistory(req, res) {
    try {
      const { roomId } = req.params;
      const userId = this.getUserIdOrReject(req, res);
      if (!userId) return;
      const preferredLanguage = req.preferredLanguage || 'en';
      
      const chatRoom = await ChatRoom.findById(roomId);

      if (!chatRoom) {
        return res.status(404).json({
          success: false,
          message: getMessage('error', 'chat_not_found', preferredLanguage),
        });
      }

      const isParticipant = chatRoom.participants.some(
        (participant) => participant.user.toString() === userId.toString(),
      );

      if (!isParticipant) {
        return res.status(403).json({
          success: false,
          message: getMessage('error', 'chat_not_authorized', preferredLanguage),
        });
      }

      const calls = chatRoom.videoCalls
        .filter((call) => call.endedAt)
        .sort((a, b) => b.startedAt - a.startedAt)
        .map((call) => ({
          id: call.roomId,
          startedAt: call.startedAt,
          endedAt: call.endedAt,
          duration: call.duration,
          participants: call.participants.length,
        }));

      return res.json({
        success: true,
        data: calls,
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage || 'en');
    }
  }

  // Generate ZegoCloud token
  generateZegoToken(appId, serverSecret, roomId, userId) {
    const nonce = crypto.randomBytes(16).toString('hex');
    const timestamp = Math.floor(Date.now() / 1000);
    const expiration = timestamp + 24 * 60 * 60;

    const payload = {
      app_id: appId,
      user_id: userId.toString(),
      nonce,
      timestamp,
      expiration,
      room_id: roomId,
      privilege: {
        1: 1, 
        2: 1, 
      },
    };

    const signature = crypto
      .createHmac('sha256', serverSecret)
      .update(JSON.stringify(payload))
      .digest('hex');

    return Buffer.from(
      JSON.stringify({
        ...payload,
        signature,
      }),
    ).toString('base64');
  }

  // Verify webhook signature
  verifyWebhookSignature(body, signature) {
    if (!env.ZEGOCLOUD_WEBHOOK_SECRET) {
      // If webhook secret is not configured, log warning in production
      if (env.isProduction) {
        logger.warn('Webhook secret not configured');
        return false;
      }
      return true; // Allow in development
    }

    if (!signature) {
      return false;
    }

    const expected = crypto
      .createHmac('sha256', env.ZEGOCLOUD_WEBHOOK_SECRET)
      .update(JSON.stringify(body))
      .digest('hex');

    return crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expected)
    );
  }

  // Handle room destroy event from ZegoCloud
  async handleRoomDestroy(roomId, duration) {
    try {
      const chatRoom = await ChatRoom.findOne({
        'videoCalls.roomId': roomId,
      });

      if (!chatRoom) {
        logger.warn('Chat room not found for video call', { roomId });
        return;
      }

      const videoCall = chatRoom.videoCalls.find((entry) => entry.roomId === roomId);

      if (videoCall && !videoCall.endedAt) {
        videoCall.endedAt = new Date();
        videoCall.duration = duration || 0;
        await chatRoom.save();
        
        logger.info('Video call marked as ended via webhook', { roomId, duration });
      }
    } catch (error) {
      logger.error('Error handling video room destroy event', {
        error: error.message,
        stack: error.stack,
        roomId,
      });
      throw error; // Re-throw to be caught by webhook handler
    }
  }

  // Handle user join event from ZegoCloud
  async handleUserJoin(roomId, userId) {
    try {
      const chatRoom = await ChatRoom.findOne({
        'videoCalls.roomId': roomId,
      });

      if (!chatRoom) {
        logger.warn('Chat room not found for user join', { roomId, userId });
        return;
      }

      const videoCall = chatRoom.videoCalls.find((entry) => entry.roomId === roomId);

      if (videoCall && !videoCall.participants.includes(userId)) {
        videoCall.participants.push(userId);
        await chatRoom.save();
        
        logger.info('User added to video call participants', { roomId, userId });
      }
    } catch (error) {
      logger.error('Error handling video room join event', {
        error: error.message,
        stack: error.stack,
        roomId,
        userId,
      });
      throw error;
    }
  }

  // Format duration for display
  formatDuration(seconds) {
    if (!seconds || seconds < 0) {
      return '0:00';
    }

    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  }

  // Centralized error handler
  handleError(error, res, preferredLanguage = 'en') {
    logger.error('Video call controller error', { 
      error: error.message, 
      stack: error.stack 
    });

    const errorMap = {
      ZEGOCLOUD_CONFIG_MISSING: {
        status: 500,
        message: 'Video call service not configured',
      },
      INVALID_TOKEN: {
        status: 400,
        message: 'Invalid token parameters',
      },
    };

    const mapped = errorMap[error.message];

    if (mapped) {
      return res.status(mapped.status).json({
        success: false,
        message: mapped.message,
      });
    }

    return res.status(500).json({
      success: false,
      message: getMessage('error', 'server_error', preferredLanguage),
    });
  }
}

export default new VideoCallController();
