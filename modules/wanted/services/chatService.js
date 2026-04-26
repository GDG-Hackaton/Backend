import { ChatRoom, Message, WantedProfile, WantedPost, Claim } from '../index.js';
import { redis } from '../../../config/redis.js';
import { env } from '../../../config/env.js';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import emailService from '../../../services/emailService.js';
import { getMessage } from '../utils/messages.js';
import logger from '../../../utils/logger.js';
import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';

class ChatService {
  constructor() {
    this.io = null;
    this.rootIo = null;
    this.namespace = env.WANTED_SOCKET_NAMESPACE || '/wanted';
    this.userSockets = new Map(); 
    this.socketUsers = new Map(); 
    this.typingTimeouts = new Map();
    this.connectedUsers = new Map(); 
  }

  /**
   * Initialize Socket.io with authentication
   */
  async initialize(serverOrIo) {
    if (this.io) {
      return this.io;
    }

    const socketOptions = {
      cors: {
        origin: env.isProduction ? (env.CLIENT_URLS || []) : true,
        methods: ['GET', 'POST'],
        credentials: true,
      },
      pingTimeout: 60000,
      pingInterval: 25000,
      transports: ['websocket', 'polling'],
    };

    this.rootIo = typeof serverOrIo?.of === 'function'
      ? serverOrIo
      : new Server(serverOrIo, socketOptions);

    this.io = this.rootIo.of(this.namespace);

    // Authentication middleware
    this.io.use(async (socket, next) => {
      try {
        const token = socket.handshake.auth.token || 
                     socket.handshake.query.token;
        
        if (!token) {
          return next(new Error('Authentication required'));
        }

        const decoded = jwt.verify(token, env.JWT_SECRET);
        const profile = await WantedProfile.findOne({ userId: decoded.id });
        
        if (!profile) {
          return next(new Error('Profile not found'));
        }

        socket.userId = decoded.id;
        socket.userProfile = profile;
        next();
      } catch (error) {
        logger.error('Socket authentication failed', { error: error.message });
        next(new Error('Authentication failed'));
      }
    });

    // Handle connections
    this.io.on('connection', (socket) => this.handleConnection(socket));

    logger.info('Chat service initialized successfully', {
      namespace: this.namespace,
    });
    return this.io;
  }

  /**
   * Handle new socket connection
   */
  async handleConnection(socket) {
    const userId = socket.userId.toString();
    const profile = socket.userProfile;

    try {
      if (!this.userSockets.has(userId)) {
        this.userSockets.set(userId, new Set());
      }
      this.userSockets.get(userId).add(socket.id);
      this.socketUsers.set(socket.id, userId);

      this.connectedUsers.set(userId, {
        profile: {
          realName: profile.realName,
          displayName: profile.displayName,
          trustScore: profile.trustScore,
        },
        lastSeen: new Date(),
      });

      logger.info('User connected to chat', {
        userId,
        socketCount: this.userSockets.get(userId).size,
      });

      await this.joinUserRooms(socket, userId);
      this.broadcastUserStatus(userId, true);
      this.setupEventHandlers(socket, userId);

      socket.emit('connected', {
        userId,
        profile: this.connectedUsers.get(userId).profile,
      });

    } catch (error) {
      logger.error('Error handling connection', {
        userId,
        error: error.message,
        stack: error.stack,
      });
    }
  }

  /**
   * Set up socket event handlers
   */
  setupEventHandlers(socket, userId) {
    socket.on('join-room', (roomId) => this.handleJoinRoom(socket, userId, roomId));
    socket.on('leave-room', (roomId) => this.handleLeaveRoom(socket, userId, roomId));
    socket.on('send-message', (data) => this.handleSendMessage(socket, userId, data));
    socket.on('mark-read', (data) => this.handleMarkRead(socket, userId, data));
    socket.on('typing', (data) => {
      const { roomId, isTyping } = data || {};
      if (roomId) {
        if (isTyping) this.handleTypingStart(socket, userId, roomId);
        else this.handleTypingStop(socket, userId, roomId);
      }
    });
    socket.on('typing-start', (roomId) => this.handleTypingStart(socket, userId, roomId));
    socket.on('typing-stop', (roomId) => this.handleTypingStop(socket, userId, roomId));
    socket.on('get-unread-counts', () => this.sendUnreadCounts(socket, userId));
    socket.on('disconnect', () => this.handleDisconnect(socket, userId));
  }

  /**
   * Join all user's active chat rooms
   */
  async joinUserRooms(socket, userId) {
    try {
      const activeRooms = await ChatRoom.find({
        'participants.user': userId,
        'participants.hasLeft': false,
        expiresAt: { $gt: new Date() },
      }).select('_id participants');

      for (const room of activeRooms) {
        socket.join(`chat:${room._id}`);
      }

      logger.info('User joined rooms', {
        userId,
        roomCount: activeRooms.length,
      });
    } catch (error) {
      logger.error('Error joining user rooms', {
        userId,
        error: error.message,
      });
    }
  }

  /**
   * Handle joining a specific chat room
   */
  async handleJoinRoom(socket, userId, roomId) {
    try {
      const room = await ChatRoom.findById(roomId);
      
      if (!room) {
        return socket.emit('error', {
          code: 'ROOM_NOT_FOUND',
          message: 'Chat room not found',
        });
      }

      if (!room.isParticipant(userId)) {
        return socket.emit('error', {
          code: 'ACCESS_DENIED',
          message: 'You are not a participant in this chat',
        });
      }

      if (new Date() > room.expiresAt) {
        return socket.emit('error', {
          code: 'CHAT_EXPIRED',
          message: 'This chat has expired',
        });
      }

      socket.join(`chat:${roomId}`);

      const messages = await Message.find({ chatRoom: roomId })
        .sort({ createdAt: -1 })
        .limit(50)
        .populate('sender', 'realName displayName')
        .lean();

      const otherParticipant = room.participants.find(
        p => p.user.toString() !== userId
      );
      
      let otherUser = null;
      if (otherParticipant) {
        const otherProfile = await WantedProfile.findById(otherParticipant.profile)
          .select('realName displayName trustScore lastActive');
        otherUser = {
          ...otherProfile?.toObject(),
          isOnline: this.isUserOnline(otherParticipant.user.toString()),
        };
      }

      const participant = room.participants.find(
        p => p.user.toString() === userId
      );
      if (participant) {
        participant.lastRead = new Date();
        await room.save();
      }

      socket.emit('room-joined', {
        roomId,
        messages: messages.reverse(),
        otherUser,
        expiresAt: room.expiresAt,
        claim: room.claim,
      });

      socket.to(`chat:${roomId}`).emit('user-joined-room', {
        userId,
        timestamp: new Date(),
      });

    } catch (error) {
      logger.error('Error joining room', {
        userId,
        roomId,
        error: error.message,
      });
      socket.emit('error', {
        code: 'JOIN_FAILED',
        message: 'Failed to join chat room',
      });
    }
  }

  /**
   * Handle leaving a chat room
   */
  handleLeaveRoom(socket, userId, roomId) {
    socket.leave(`chat:${roomId}`);
    socket.emit('room-left', { roomId });
    
    socket.to(`chat:${roomId}`).emit('user-left-room', {
      userId,
      timestamp: new Date(),
    });
  }

  /**
   * Handle sending a message
   */
  async handleSendMessage(socket, userId, data) {
    try {
      const { roomId, content, type = 'text', metadata = {}, tempId } = data;

      if (!roomId || !content) {
        return socket.emit('error', {
          code: 'INVALID_INPUT',
          message: 'Room ID and content are required',
        });
      }

      if (content.length > 5000) {
        return socket.emit('error', {
          code: 'CONTENT_TOO_LONG',
          message: 'Message too long (max 5000 characters)',
        });
      }

      const rateLimitKey = `chat:msg:rate:${userId}:${roomId}`;
      const msgCount = await redis.incr(rateLimitKey);
      await redis.expire(rateLimitKey, 60);

      if (msgCount > 30) {
        return socket.emit('error', {
          code: 'RATE_LIMITED',
          message: 'Message rate limit exceeded. Please slow down.',
        });
      }

      const room = await ChatRoom.findById(roomId);
      
      if (!room) {
        return socket.emit('error', {
          code: 'ROOM_NOT_FOUND',
          message: 'Chat room not found',
        });
      }

      if (!room.isParticipant(userId)) {
        return socket.emit('error', {
          code: 'ACCESS_DENIED',
          message: 'You are not a participant',
        });
      }

      if (new Date() > room.expiresAt) {
        return socket.emit('error', {
          code: 'CHAT_EXPIRED',
          message: 'This chat has expired',
        });
      }

      const sanitizedContent = this.sanitizeContent(content);

      const message = await Message.create({
        chatRoom: roomId,
        sender: userId,
        type,
        content: sanitizedContent,
        metadata: this.sanitizeMetadata(metadata),
      });

      await message.populate('sender', 'realName displayName');

      room.lastMessageAt = new Date();
      await room.save();

      this.io.to(`chat:${roomId}`).emit('new-message', {
        ...message.toObject(),
        tempId,
      });

      this.handleTypingStop(socket, userId, roomId);

      this.sendMessageNotifications(room, message, userId).catch(err => {
        logger.error('Failed to send message notifications', { error: err.message });
      });

    } catch (error) {
      logger.error('Error sending message', {
        userId,
        error: error.message,
        stack: error.stack,
      });
      socket.emit('error', {
        code: 'SEND_FAILED',
        message: 'Failed to send message',
      });
    }
  }

  /**
   * Handle marking messages as read
   */
  async handleMarkRead(socket, userId, data) {
    try {
      const { roomId, messageIds } = data;

      if (!roomId || !messageIds?.length) return;

      await Message.updateMany(
        {
          _id: { $in: messageIds },
          chatRoom: roomId,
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

      const room = await ChatRoom.findById(roomId);
      if (room) {
        const participant = room.participants.find(
          p => p.user.toString() === userId
        );
        if (participant) {
          participant.lastRead = new Date();
          await room.save();
        }
      }

      socket.to(`chat:${roomId}`).emit('messages-read', {
        userId,
        messageIds,
        timestamp: new Date(),
      });

    } catch (error) {
      logger.error('Error marking messages read', {
        userId,
        error: error.message,
      });
    }
  }

  /**
   * Handle typing start
   */
  handleTypingStart(socket, userId, roomId) {
    this.clearTypingTimeout(userId, roomId);

    socket.to(`chat:${roomId}`).emit('user-typing', {
      userId,
      isTyping: true,
    });

    const timeoutKey = `${userId}:${roomId}`;
    const timeout = setTimeout(() => {
      this.handleTypingStop(socket, userId, roomId);
    }, 5000);

    this.typingTimeouts.set(timeoutKey, timeout);
  }

  /**
   * Handle typing stop
   */
  handleTypingStop(socket, userId, roomId) {
    this.clearTypingTimeout(userId, roomId);

    socket.to(`chat:${roomId}`).emit('user-typing', {
      userId,
      isTyping: false,
    });
  }

  /**
   * Clear typing timeout
   */
  clearTypingTimeout(userId, roomId) {
    const timeoutKey = `${userId}:${roomId}`;
    const existingTimeout = this.typingTimeouts.get(timeoutKey);
    
    if (existingTimeout) {
      clearTimeout(existingTimeout);
      this.typingTimeouts.delete(timeoutKey);
    }
  }

  /**
   * Handle disconnection
   */
  async handleDisconnect(socket, userId) {
    try {
      const userSocketSet = this.userSockets.get(userId);
      if (userSocketSet) {
        userSocketSet.delete(socket.id);
        
        if (userSocketSet.size === 0) {
          this.userSockets.delete(userId);
          this.broadcastUserStatus(userId, false);
          
          if (this.connectedUsers.has(userId)) {
            this.connectedUsers.get(userId).lastSeen = new Date();
          }
        }
      }

      this.socketUsers.delete(socket.id);

      logger.info('User disconnected from chat', {
        userId,
        remainingSockets: this.userSockets.get(userId)?.size || 0,
      });

    } catch (error) {
      logger.error('Error handling disconnect', {
        userId,
        error: error.message,
      });
    }
  }

  /**
   * Send unread message counts to user
   */
  async sendUnreadCounts(socket, userId) {
    try {
      const activeRooms = await ChatRoom.find({
        'participants.user': userId,
        'participants.hasLeft': false,
        expiresAt: { $gt: new Date() },
      });

      const unreadCounts = {};
      
      for (const room of activeRooms) {
        unreadCounts[room._id] = await room.getUnreadCount(userId);
      }

      socket.emit('unread-counts', unreadCounts);

    } catch (error) {
      logger.error('Error getting unread counts', {
        userId,
        error: error.message,
      });
    }
  }

  /**
   * Broadcast user online/offline status
   */
  async broadcastUserStatus(userId, isOnline) {
    try {
      const rooms = await ChatRoom.find({
        'participants.user': userId,
        'participants.hasLeft': false,
      }).select('_id');

      for (const room of rooms) {
        this.io.to(`chat:${room._id}`).emit('user-status', {
          userId,
          isOnline,
          lastSeen: isOnline ? null : new Date(),
        });
      }
    } catch (error) {
      logger.error('Error broadcasting user status', {
        userId,
        error: error.message,
      });
    }
  }

  /**
   * Send email notifications for offline messages
   */
  async sendMessageNotifications(room, message, senderId) {
    try {
      const offlineParticipants = room.participants.filter(p => {
        const userId = p.user.toString();
        return userId !== senderId && 
               !p.hasLeft && 
               !this.isUserOnline(userId);
      });

      for (const participant of offlineParticipants) {
        const profile = await WantedProfile.findById(participant.profile)
          .populate('userId', 'email');

        if (!profile?.userId?.email) continue;
        if (!profile.privacySettings?.allowNotifications) continue;

        const lang = profile.preferredLanguage || 'en';
        const preview = message.type === 'text' 
          ? message.content.substring(0, 100) 
          : `[${message.type}]`;

        const emailData = this.generateNotificationEmail(
          room, message, preview, lang
        );

        await emailService.sendEmail({
          to: profile.userId.email,
          ...emailData,
        });
      }
    } catch (error) {
      logger.error('Error sending message notifications', {
        error: error.message,
      });
    }
  }

  /**
   * Generate notification email
   */
  generateNotificationEmail(room, message, preview, language) {
    const chatUrl = `${env.FRONTEND_URL || env.CLIENT_URL}/chat/${room._id}`;

    if (language === 'am') {
      return {
        subject: 'አዲስ መልእክት - ፈላጊዬ',
        html: `
          <div dir="ltr" style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <div style="background: #4F46E5; color: white; padding: 20px; border-radius: 10px 10px 0 0;">
              <h2 style="margin: 0;">ፈላጊዬ - አዲስ መልእክት</h2>
            </div>
            <div style="background: #F9FAFB; padding: 20px; border-radius: 0 0 10px 10px;">
              <p>አዲስ መልእክት ደርሶዎታል፡</p>
              <div style="background: white; padding: 15px; border-left: 4px solid #4F46E5; margin: 15px 0;">
                <p style="margin: 0; color: #374151;">${preview}${message.content.length > 100 ? '...' : ''}</p>
              </div>
              <a href="${chatUrl}" style="display: inline-block; background: #4F46E5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; margin-top: 10px;">
                ቻት ይክፈቱ
              </a>
            </div>
          </div>
        `,
      };
    }

    return {
      subject: 'New Message - From Reunited',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #4F46E5; color: white; padding: 20px; border-radius: 10px 10px 0 0;">
            <h2 style="margin: 0;">Reunite - New Message</h2>
          </div>
          <div style="background: #F9FAFB; padding: 20px; border-radius: 0 0 10px 10px;">
            <p>You have a new message:</p>
            <div style="background: white; padding: 15px; border-left: 4px solid #4F46E5; margin: 15px 0;">
              <p style="margin: 0; color: #374151;">${preview}${message.content.length > 100 ? '...' : ''}</p>
            </div>
            <a href="${chatUrl}" style="display: inline-block; background: #4F46E5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; margin-top: 10px;">
              Open Chat
            </a>
          </div>
        </div>
      `,
    };
  }

  /**
   * Create chat room when claim is approved
   */
  async createChatRoom(claim, post) {
    const room = await ChatRoom.create({
      claim: claim._id,
      participants: [
        {
          user: post.poster,
          profile: post.posterProfile,
          role: 'poster',
        },
        {
          user: claim.claimant,
          profile: claim.claimantProfile,
          role: 'claimant',
        },
      ],
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    });

    const claimantProfile = await WantedProfile.findById(claim.claimantProfile);
    await Message.create({
      chatRoom: room._id,
      sender: post.poster,
      type: 'system',
      content: `${claimantProfile?.realName || 'User'} has joined the chat`,
      metadata: { systemAction: 'user_joined' },
    });

    this.notifyNewChatRoom(room, post, claim);

    return room;
  }

  /**
   * Notify users about new chat room
   */
  async notifyNewChatRoom(room, post, claim) {
    const roomData = {
      roomId: room._id,
      claimId: claim._id,
      postId: post._id,
      expiresAt: room.expiresAt,
    };

    const posterId = post.poster.toString();
    if (this.isUserOnline(posterId)) {
      this.sendToUser(posterId, 'new-chat-room', roomData);
    }

    const claimantId = claim.claimant.toString();
    if (this.isUserOnline(claimantId)) {
      this.sendToUser(claimantId, 'new-chat-room', roomData);
    }
  }

  /**
   * Send event to specific user
   */
  sendToUser(userId, event, data) {
    const sockets = this.userSockets.get(userId.toString());
    if (sockets) {
      sockets.forEach(socketId => {
        this.io.to(socketId).emit(event, data);
      });
    }
  }

  /**
   * Check if user is online
   */
  isUserOnline(userId) {
    const sockets = this.userSockets.get(userId.toString());
    return sockets && sockets.size > 0;
  }

  /**
   * Get user's online status
   */
  getUserStatus(userId) {
    const isOnline = this.isUserOnline(userId);
    const user = this.connectedUsers.get(userId.toString());
    
    return {
      isOnline,
      lastSeen: isOnline ? null : user?.lastSeen || null,
    };
  }

  /**
   * Sanitize message content
   */
  sanitizeContent(content) {
    if (typeof content !== 'string') return '';
    return content
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#x27;')
      .trim();
  }

  /**
   * Sanitize metadata
   */
  sanitizeMetadata(metadata) {
    if (!metadata || typeof metadata !== 'object') return {};
    
    const sanitized = {};
    const allowedKeys = [
      'photoUrl', 'photoWidth', 'photoHeight',
      'voiceUrl', 'voiceDuration',
      'contactType', 'contactValue',
      'systemAction',
    ];

    for (const key of allowedKeys) {
      if (metadata[key] !== undefined) {
        sanitized[key] = typeof metadata[key] === 'string' 
          ? this.sanitizeContent(metadata[key]) 
          : metadata[key];
      }
    }

    return sanitized;
  }

  /**
   * REST API - Get user's chat rooms
   */
  async getUserChatRooms(userId) {
    const rooms = await ChatRoom.find({
      'participants.user': userId,
      'participants.hasLeft': false,
    })
      .populate({
        path: 'participants.profile',
        select: 'realName displayName trustScore avatarUrl',
      })
      .populate({
        path: 'claim',
        populate: {
          path: 'post',
          select: 'memoryText city year',
        },
      })
      .sort({ lastMessageAt: -1 })
      .lean();

    const roomsWithDetails = await Promise.all(
      rooms.map(async (room) => {
        const lastMessage = await Message.findOne({ chatRoom: room._id })
          .sort({ createdAt: -1 })
          .populate('sender', 'realName')
          .lean();

        const unreadCount = await Message.countDocuments({
          chatRoom: room._id,
          sender: { $ne: userId },
          createdAt: { $gt: room.participants.find(p => p.user.toString() === userId.toString())?.lastRead || 0 },
        });

        const otherParticipant = room.participants.find(
          p => p.user.toString() !== userId.toString()
        );

        return {
          ...room,
          lastMessage,
          unreadCount,
          otherUser: otherParticipant ? {
            ...otherParticipant.profile,
            isOnline: this.isUserOnline(otherParticipant.user.toString()),
          } : null,
        };
      })
    );

    return roomsWithDetails;
  }

  /**
   * REST API - Get chat history
   */
  async getChatHistory(roomId, userId, page = 1, limit = 50) {
    const chatRoom = await ChatRoom.findById(roomId);
    
    if (!chatRoom) {
      throw new Error("CHAT_NOT_FOUND");
    }
    
    const isParticipant = chatRoom.participants.some((participant) => {
      const participantUserId = participant.user?.toString();
      const currentUserId = userId?.toString() || userId;
      return participantUserId === currentUserId && !participant.hasLeft;
    });
    
    if (!isParticipant) {
      throw new Error("ACCESS_DENIED");
    }

    const skip = (page - 1) * limit;

    const messages = await Message.find({ chatRoom: roomId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate("sender", "realName displayName");

    return messages.reverse();
  }

  /**
   * REST API - Send message
   */
  async sendMessage(roomId, userId, { content, type = "text", metadata = {} }) {
    const chatRoom = await ChatRoom.findById(roomId);

    if (!chatRoom || !chatRoom.isParticipant(userId)) {
      throw new Error("ACCESS_DENIED");
    }

    if (new Date() > chatRoom.expiresAt) {
      throw new Error("CHAT_EXPIRED");
    }

    let cleanContent = content;
    let cleanMetadata = { ...metadata };

    if (type === 'photo') {
      if (content) {
        cleanContent = this.stripOriginFromUrl(content);
      }
      if (metadata.photoUrl) {
        cleanMetadata.photoUrl = this.stripOriginFromUrl(metadata.photoUrl);
      }
    }

    const message = await Message.create({
      chatRoom: roomId,
      sender: userId,
      type,
      content: cleanContent,
      metadata: cleanMetadata,
    });

    await message.populate("sender", "realName displayName");

    chatRoom.lastMessageAt = new Date();
    await chatRoom.save();

    await this.sendMessageNotifications(chatRoom, message, userId);

    return message;
  }

  /**
   * Strip origin from URL - keep only path
   */
  stripOriginFromUrl(url) {
    if (!url) return url;
    
    try {
      const urlObj = new URL(url);
      return urlObj.pathname + urlObj.search;
    } catch {
      return url;
    }
  }

  /**
   * Broadcast message to room
   */
  broadcastMessage(message) {
    if (this.io) {
      this.io.to(`chat:${message.chatRoom}`).emit('new-message', message);
    }
  }

  /**
   * ✅ Upload photo - NESTED wanted/chat path
   */
  async uploadPhoto(file, userId) {
    try {
      const originalPath = file.path;
      const filename = file.filename;
      
      let metadata;
      try {
        metadata = await sharp(originalPath).metadata();
      } catch (err) {
        console.error('Failed to read image metadata:', err);
        metadata = { width: 0, height: 0 };
      }
      
      // Optimize image
      const optimizedPath = originalPath.replace(/(\.[\w]+)$/, '-optimized$1');
      
      await sharp(originalPath)
        .resize(1920, 1920, { 
          fit: 'inside', 
          withoutEnlargement: true 
        })
        .jpeg({ quality: 85 })
        .toFile(optimizedPath);
      
      await fs.rename(optimizedPath, originalPath);
      
      // ✅ NESTED PATH: /uploads/wanted/chat/filename
      const relativeUrl = `/uploads/wanted/chat/${filename}`;
      
      console.log('✅ Photo uploaded successfully:', {
        url: relativeUrl,
        width: metadata.width,
        height: metadata.height,
        filePath: originalPath,
      });
      
      return {
        url: relativeUrl,
        width: metadata.width || 0,
        height: metadata.height || 0,
      };
    } catch (error) {
      console.error('Photo upload failed:', error);
      throw error;
    }
  }

  /**
   * Leave chat room
   */
  async leaveChatRoom(roomId, userId) {
    const room = await ChatRoom.findById(roomId);
    
    if (!room) throw new Error('CHAT_NOT_FOUND');
    
    const participant = room.participants.find(
      p => p.user.toString() === userId
    );
    
    if (!participant) throw new Error('NOT_PARTICIPANT');
    
    participant.hasLeft = true;
    await room.save();

    const profile = await WantedProfile.findOne({ userId });
    await Message.create({
      chatRoom: roomId,
      sender: userId,
      type: 'system',
      content: `${profile?.realName || 'User'} has left the chat`,
      metadata: { systemAction: 'user_left' },
    });

    this.io?.to(`chat:${roomId}`).emit('user-left-chat', {
      userId,
      timestamp: new Date(),
    });

    return true;
  }
}

// Export singleton
const chatService = new ChatService();
chatService.initializeSocket = chatService.initialize;
export default chatService;
