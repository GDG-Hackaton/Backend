import { ChatRoom } from '../models/ChatRoom.js';
import { Message } from '../models/Message.js';
import { WantedProfile } from '../models/WantedProfile.js';
import { WantedPost } from '../models/WantedPost.js';
import { redis } from '../../../config/redis.js';
import jwt from 'jsonwebtoken';
import emailService from '../../../services/emailService.js';
import { getMessage } from '../utils/messages.js';
import { env } from '../../../config/env.js';
import logger from '../../../utils/logger.js';

class ChatHandler {
  constructor(io) {
    this.io = io;
    this.userSockets = new Map(); 
    this.socketUsers = new Map(); 
    this.typingTimeouts = new Map();
  }


  initialize() {
    this.io.use(async (socket, next) => {
      try {
        const token = socket.handshake.auth.token;
        if (!token) {
          return next(new Error('Authentication required'));
        }

        const decoded = jwt.verify(token, env.JWT_SECRET);
        socket.userId = decoded.id;
        
        // Verify user has profile
        const profile = await WantedProfile.findOne({ userId: decoded.id });
        if (!profile) {
          return next(new Error('Profile not found'));
        }
        
        socket.userProfile = profile;
        next();
      } catch (error) {
        logger.error('Socket auth error', { error: error.message, stack: error.stack });
        next(new Error('Authentication failed'));
      }
    });

    this.io.on('connection', (socket) => this.handleConnection(socket));
    logger.info('Socket.io chat handler initialized');
  }

  /**
   * Handle new socket connection
   */
  async handleConnection(socket) {
    const userId = socket.userId;
    const profile = socket.userProfile;

    // Store user sockets
    if (!this.userSockets.has(userId)) {
      this.userSockets.set(userId, new Set());
    }
    this.userSockets.get(userId).add(socket.id);
    this.socketUsers.set(socket.id, userId);

    logger.info('User connected to socket chat', {
      userId: userId?.toString(),
      activeSockets: this.userSockets.get(userId).size,
    });

    // Join user's chat rooms
    await this.joinUserRooms(socket, userId);

    // Notify others user is online
    this.broadcastUserStatus(userId, true);

    // Event handlers
    socket.on('join-room', (roomId) => this.handleJoinRoom(socket, roomId));
    socket.on('leave-room', (roomId) => this.handleLeaveRoom(socket, roomId));
    socket.on('send-message', (data) => this.handleSendMessage(socket, data));
    socket.on('mark-read', (data) => this.handleMarkRead(socket, data));
    socket.on('typing', (data) => this.handleTyping(socket, data));
    socket.on('get-unread-counts', () => this.handleGetUnreadCounts(socket));
    socket.on('disconnect', () => this.handleDisconnect(socket));
  }



 
//  notify poster when a new claim is received

async handleNewClaim(claim) {
  try {
    const post = await WantedPost.findById(claim.post);
    if (!post) return;

    const posterId = post.poster.toString();
    const posterSockets = this.userSockets.get(posterId);
    
    if (posterSockets && posterSockets.size > 0) {
      const claimantProfile = await WantedProfile.findById(claim.claimantProfile);
      
      posterSockets.forEach(socketId => {
        this.io.to(socketId).emit('new-claim', {
          claimId: claim._id,
          postId: post._id,
          claimantName: claimantProfile?.realName || 'Someone',
          message: claim.messageToPoster,
          timestamp: new Date(),
        });
      });
    }
  } catch (error) {
      logger.error('Failed to send claim notification', { error: error.message, stack: error.stack });
  }
}
  /**
   * Join all user's chat rooms
   */
  async joinUserRooms(socket, userId) {
    try {
      const chatRooms = await ChatRoom.find({
        'participants.user': userId,
        'participants.hasLeft': false,
      });

      for (const room of chatRooms) {
        socket.join(`chat:${room._id}`);
      }

      // Send initial unread counts
      await this.handleGetUnreadCounts(socket);
    } catch (error) {
      logger.error('Error joining chat rooms', { error: error.message, stack: error.stack });
    }
  }

  /**
   * Handle joining a specific room
   */
  async handleJoinRoom(socket, roomId) {
    try {
      const userId = socket.userId;

      const chatRoom = await ChatRoom.findById(roomId);
      if (!chatRoom || !chatRoom.isParticipant(userId)) {
        socket.emit('error', { 
          message: 'Access denied',
          code: 'ACCESS_DENIED',
        });
        return;
      }

      socket.join(`chat:${roomId}`);

      // Get recent messages
      const messages = await Message.find({ chatRoom: roomId })
        .sort({ createdAt: -1 })
        .limit(50)
        .populate('sender', 'realName displayName')
        .lean();

      socket.emit('room-joined', {
        roomId,
        messages: messages.reverse(),
      });

      // Update last read
      const participant = chatRoom.participants.find(
        p => p.user.toString() === userId.toString()
      );
      if (participant) {
        participant.lastRead = new Date();
        await chatRoom.save();
      }

      // Notify others
      socket.to(`chat:${roomId}`).emit('user-joined-room', {
        userId,
        timestamp: new Date(),
      });
    } catch (error) {
      logger.error('Error joining room', { error: error.message, stack: error.stack });
      socket.emit('error', { message: 'Failed to join room' });
    }
  }

  /**
   * Handle leaving room
   */
  handleLeaveRoom(socket, roomId) {
    socket.leave(`chat:${roomId}`);
    socket.emit('room-left', { roomId });
  }

  /**
   * Handle sending a message
   */
  async handleSendMessage(socket, data) {
    try {
      const { roomId, content, type = 'text', metadata = {} } = data;
      const userId = socket.userId;

      const chatRoom = await ChatRoom.findById(roomId);
      if (!chatRoom || !chatRoom.isParticipant(userId)) {
        socket.emit('error', { 
          message: 'Access denied',
          code: 'ACCESS_DENIED',
        });
        return;
      }

      // Check if chat expired
      if (new Date() > chatRoom.expiresAt) {
        socket.emit('error', { 
          message: 'Chat has expired',
          code: 'CHAT_EXPIRED',
        });
        return;
      }

      // Rate limiting
      const rateLimitKey = `msg:rate:${userId}:${roomId}`;
      const msgCount = await redis.incr(rateLimitKey);
      await redis.expire(rateLimitKey, 60);
      
      if (msgCount > 30) {
        socket.emit('error', { 
          message: 'Message rate limit exceeded',
          code: 'RATE_LIMIT',
        });
        return;
      }

      // Create message
      const message = await Message.create({
        chatRoom: roomId,
        sender: userId,
        type,
        content: this.sanitizeContent(content),
        metadata,
      });

      await message.populate('sender', 'realName displayName');

      // Update chat room
      chatRoom.lastMessageAt = new Date();
      await chatRoom.save();

      // Broadcast to room
      this.io.to(`chat:${roomId}`).emit('new-message', message);

      // Clear typing indicator
      this.clearTypingIndicator(roomId, userId);

      // Send notifications to offline participants
      await this.sendMessageNotifications(chatRoom, message, userId);

      // Acknowledge sender
      socket.emit('message-sent', {
        tempId: data.tempId,
        message,
      });
    } catch (error) {
      logger.error('Error sending message', { error: error.message, stack: error.stack });
      socket.emit('error', { 
        message: 'Failed to send message',
        code: 'SEND_FAILED',
      });
    }
  }

  /**
   * Handle marking messages as read
   */
  async handleMarkRead(socket, data) {
    try {
      const { roomId, messageIds } = data;
      const userId = socket.userId;

      await Message.updateMany(
        {
          _id: { $in: messageIds },
          'readBy.user': { $ne: userId },
        },
        {
          $push: {
            readBy: {
              user: userId,
              readAt: new Date(),
            },
          },
        }
      );

      // Update participant's last read
      const chatRoom = await ChatRoom.findById(roomId);
      if (chatRoom) {
        const participant = chatRoom.participants.find(
          p => p.user.toString() === userId.toString()
        );
        if (participant) {
          participant.lastRead = new Date();
          await chatRoom.save();
        }
      }

      // Notify others
      socket.to(`chat:${roomId}`).emit('messages-read', {
        userId,
        messageIds,
        timestamp: new Date(),
      });
    } catch (error) {
      logger.error('Error marking messages as read', { error: error.message, stack: error.stack });
    }
  }

  /**
   * Handle typing indicator
   */
  handleTyping(socket, data) {
    const { roomId, isTyping } = data;
    const userId = socket.userId;

    // Clear existing timeout
    this.clearTypingIndicator(roomId, userId);

    if (isTyping) {
      socket.to(`chat:${roomId}`).emit('user-typing', {
        userId,
        isTyping: true,
      });

      // Auto-clear after 5 seconds
      const timeoutKey = `${roomId}:${userId}`;
      const timeout = setTimeout(() => {
        this.clearTypingIndicator(roomId, userId);
      }, 5000);
      
      this.typingTimeouts.set(timeoutKey, timeout);
    }
  }

  /**
   * Clear typing indicator
   */
  clearTypingIndicator(roomId, userId) {
    const timeoutKey = `${roomId}:${userId}`;
    const existingTimeout = this.typingTimeouts.get(timeoutKey);
    
    if (existingTimeout) {
      clearTimeout(existingTimeout);
      this.typingTimeouts.delete(timeoutKey);
    }

    this.io.to(`chat:${roomId}`).emit('user-typing', {
      userId,
      isTyping: false,
    });
  }

  /**
   * Handle getting unread counts
   */
  async handleGetUnreadCounts(socket) {
    try {
      const userId = socket.userId;

      const chatRooms = await ChatRoom.find({
        'participants.user': userId,
        'participants.hasLeft': false,
      });

      const unreadCounts = {};
      for (const room of chatRooms) {
        unreadCounts[room._id] = await room.getUnreadCount(userId);
      }

      socket.emit('unread-counts', unreadCounts);
    } catch (error) {
      logger.error('Error getting unread counts', { error: error.message, stack: error.stack });
    }
  }

  /**
   * Handle socket disconnect
   */
  async handleDisconnect(socket) {
    const userId = this.socketUsers.get(socket.id);
    
    if (userId) {
      const userSocketSet = this.userSockets.get(userId);
      if (userSocketSet) {
        userSocketSet.delete(socket.id);
        
        if (userSocketSet.size === 0) {
          this.userSockets.delete(userId);
          this.broadcastUserStatus(userId, false);
        }
      }
      
      this.socketUsers.delete(socket.id);
      logger.info('User disconnected from socket chat', { userId: userId?.toString() });
    }
  }

  /**
   * Broadcast user online/offline status
   */
  broadcastUserStatus(userId, isOnline) {
    // Find all rooms user is in
    ChatRoom.find({
      'participants.user': userId,
    }).then(rooms => {
      rooms.forEach(room => {
        this.io.to(`chat:${room._id}`).emit('user-status', {
          userId,
          isOnline,
        });
      });
    });
  }

  /**
   * Send notifications for new message
   */
  async sendMessageNotifications(chatRoom, message, senderId) {
    try {
      const offlineParticipants = chatRoom.participants.filter(p => {
        const userSockets = this.userSockets.get(p.user.toString());
        return (!userSockets || userSockets.size === 0) && 
               p.user.toString() !== senderId.toString() && 
               !p.hasLeft;
      });

      for (const participant of offlineParticipants) {
        const profile = await WantedProfile.findById(participant.profile)
          .populate('userId', 'email');

        if (profile?.userId?.email && profile.privacySettings?.allowNotifications) {
          const subject = getMessage('email', 'new_message_subject', profile.preferredLanguage);
          const html = this.generateNewMessageEmail(chatRoom, message, profile.preferredLanguage);

          await emailService.sendEmail({
            to: profile.userId.email,
            subject,
            html,
          });
        }
      }
    } catch (error) {
      logger.error('Error sending message notifications', { error: error.message, stack: error.stack });
    }
  }

  /**
   * Generate new message email HTML
   */
  generateNewMessageEmail(chatRoom, message, language) {
    const chatUrl = `${env.FRONTEND_URL}/wanted/chat/${chatRoom._id}`;
    const preview = message.type === 'text' 
      ? message.content.slice(0, 100) 
      : `[${message.type}]`;

    if (language === 'am') {
      return `
        <div dir="ltr" style="font-family: 'Noto Sans Ethiopic', Arial, sans-serif;">
          <h2 style="color: #2C2825;">በፈላጊዬ ቻት ውስጥ አዲስ መልእክት</h2>
          <p style="color: #8B8580;">አዲስ መልእክት ደርሶዎታል፡</p>
          <div style="background: #F5F0E8; padding: 15px; border-radius: 10px; margin: 15px 0;">
            <p style="color: #2C2825;">${preview}${message.content.length > 100 ? '...' : ''}</p>
          </div>
          <a href="${chatUrl}" style="background: #C4654A; color: white; padding: 12px 24px; text-decoration: none; border-radius: 25px; display: inline-block;">
            ቻት ይክፈቱ
          </a>
          <p style="color: #8B8580; font-size: 12px; margin-top: 20px;">
            ከፈላጊዬ ቡድን
          </p>
        </div>
      `;
    }

    return `
      <div style="font-family: 'Source Sans Pro', Arial, sans-serif;">
        <h2 style="color: #2C2825;">New Message in Your Reunite Chat</h2>
        <p style="color: #8B8580;">You have a new message:</p>
        <div style="background: #F5F0E8; padding: 15px; border-radius: 10px; margin: 15px 0;">
          <p style="color: #2C2825;">${preview}${message.content.length > 100 ? '...' : ''}</p>
        </div>
        <a href="${chatUrl}" style="background: #C4654A; color: white; padding: 12px 24px; text-decoration: none; border-radius: 25px; display: inline-block;">
          Open Chat
        </a>
        <p style="color: #8B8580; font-size: 12px; margin-top: 20px;">
          - The Reunite Team
        </p>
      </div>
    `;
  }

  /**
   * Sanitize message content
   */
  sanitizeContent(content) {
    if (typeof content !== 'string') return content;
    return content
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .trim();
  }

  /**
   * Check if user is online
   */
  isUserOnline(userId) {
    const sockets = this.userSockets.get(userId);
    return sockets && sockets.size > 0;
  }

  /**
   * Get online users count
   */
  getOnlineCount() {
    return this.userSockets.size;
  }
}

export default ChatHandler;
