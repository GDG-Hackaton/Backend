import crypto from 'crypto';
import { ChatRoom } from '../models/ChatRoom.js';
import { Message } from '../models/Message.js';
import { getMessage } from '../utils/messages.js';
import { env } from '../../../config/env.js';
import logger from '../../../utils/logger.js';

class VideoCallController {
  async generateToken(req, res) {
    try {
      const { roomId } = req.params;
      const userId = req.user.id;
      const preferredLanguage = req.preferredLanguage;
      const chatRoom = await ChatRoom.findById(roomId);

      if (!chatRoom) {
        return res.status(404).json({
          success: false,
          message: getMessage('error', 'chat_not_found', preferredLanguage),
        });
      }

      const isParticipant = chatRoom.participants.some(
        (participant) => participant.user.toString() === userId.toString() && !participant.hasLeft,
      );

      if (!isParticipant) {
        return res.status(403).json({
          success: false,
          message: getMessage('error', 'chat_not_authorized', preferredLanguage),
        });
      }

      if (!env.ENABLE_VIDEO_CALLS) {
        return res.status(503).json({
          success: false,
          message: getMessage('error', 'video_call_not_available', preferredLanguage),
        });
      }

      if (!env.ZEGOCLOUD_APP_ID || !env.ZEGOCLOUD_SERVER_SECRET) {
        throw new Error('ZEGOCLOUD_CONFIG_MISSING');
      }

      const videoCall = {
        roomId: `${roomId}-${Date.now()}`,
        startedBy: userId,
        startedAt: new Date(),
        participants: [userId],
      };

      const token = this.generateZegoToken(
        env.ZEGOCLOUD_APP_ID,
        env.ZEGOCLOUD_SERVER_SECRET,
        videoCall.roomId,
        userId,
      );

      chatRoom.videoCalls.push(videoCall);
      await chatRoom.save();

      await Message.create({
        chatRoom: roomId,
        sender: userId,
        type: 'system',
        content: preferredLanguage === 'am' ? 'á‹¨á‰ªá‹µá‹® áŒ¥áˆª á‰°áŒ€áˆáˆ¯áˆ' : 'Video call started',
        metadata: {
          systemAction: 'call_started',
          callId: videoCall.roomId,
        },
      });

      return res.json({
        success: true,
        data: {
          roomId: videoCall.roomId,
          token,
          appId: env.ZEGOCLOUD_APP_ID,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage);
    }
  }

  async endCall(req, res) {
    try {
      const { roomId } = req.params;
      const { callId, duration } = req.body;
      const userId = req.user.id;
      const preferredLanguage = req.preferredLanguage;
      const chatRoom = await ChatRoom.findById(roomId);

      if (!chatRoom) {
        return res.status(404).json({
          success: false,
          message: getMessage('error', 'chat_not_found', preferredLanguage),
        });
      }

      const videoCall = chatRoom.videoCalls.find((entry) => entry.roomId === callId);

      if (videoCall) {
        videoCall.endedAt = new Date();
        videoCall.duration = duration || 0;
        await chatRoom.save();
      }

      await Message.create({
        chatRoom: roomId,
        sender: userId,
        type: 'system',
        content:
          preferredLanguage === 'am'
            ? `á‹¨á‰ªá‹µá‹® áŒ¥áˆª áŠ á‰¥á‰…á‰·áˆ (${this.formatDuration(duration)})`
            : `Video call ended (${this.formatDuration(duration)})`,
        metadata: {
          systemAction: 'call_ended',
          callId,
          duration,
        },
      });

      return res.json({
        success: true,
        message: 'Call ended successfully',
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage);
    }
  }

  async webhookHandler(req, res) {
    try {
      const { event, room_id: roomId, user_id: userId, timestamp, duration } = req.body;
      const signature = req.headers['x-zego-signature'];

      if (!this.verifyWebhookSignature(req.body, signature)) {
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
        default:
          break;
      }

      return res.json({ success: true });
    } catch (error) {
      logger.error('Video call webhook error', { error: error.message, stack: error.stack });
      return res.status(500).json({ error: 'Internal server error' });
    }
  }

  async getCallHistory(req, res) {
    try {
      const { roomId } = req.params;
      const userId = req.user.id;
      const preferredLanguage = req.preferredLanguage;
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
      return this.handleError(error, res, req.preferredLanguage);
    }
  }

  generateZegoToken(appId, serverSecret, roomId, userId) {
    const nonce = crypto.randomBytes(16).toString('hex');
    const timestamp = Math.floor(Date.now() / 1000);

    const payload = {
      app_id: appId,
      user_id: userId.toString(),
      nonce,
      timestamp,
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

  verifyWebhookSignature(body, signature) {
    if (!env.ZEGOCLOUD_WEBHOOK_SECRET) {
      return !env.isProduction;
    }

    if (!signature) {
      return false;
    }

    const expected = crypto
      .createHmac('sha256', env.ZEGOCLOUD_WEBHOOK_SECRET)
      .update(JSON.stringify(body))
      .digest('hex');

    return signature === expected;
  }

  async handleRoomDestroy(roomId, duration) {
    try {
      const chatRoom = await ChatRoom.findOne({
        'videoCalls.roomId': roomId,
      });

      if (!chatRoom) {
        return;
      }

      const videoCall = chatRoom.videoCalls.find((entry) => entry.roomId === roomId);

      if (videoCall && !videoCall.endedAt) {
        videoCall.endedAt = new Date();
        videoCall.duration = duration || 0;
        await chatRoom.save();
      }
    } catch (error) {
      logger.error('Error handling video room destroy event', {
        error: error.message,
        stack: error.stack,
      });
    }
  }

  async handleUserJoin(roomId, userId) {
    try {
      const chatRoom = await ChatRoom.findOne({
        'videoCalls.roomId': roomId,
      });

      if (!chatRoom) {
        return;
      }

      const videoCall = chatRoom.videoCalls.find((entry) => entry.roomId === roomId);

      if (videoCall && !videoCall.participants.includes(userId)) {
        videoCall.participants.push(userId);
        await chatRoom.save();
      }
    } catch (error) {
      logger.error('Error handling video room join event', {
        error: error.message,
        stack: error.stack,
      });
    }
  }

  formatDuration(seconds) {
    if (!seconds) {
      return '0:00';
    }

    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  }

  handleError(error, res, preferredLanguage = 'en') {
    logger.error('Video call controller error', { error: error.message, stack: error.stack });

    const errorMap = {
      ZEGOCLOUD_CONFIG_MISSING: {
        status: 500,
        message: 'Video call service not configured',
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
