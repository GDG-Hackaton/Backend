import { ChatRoom, Message, WantedProfile } from "../index.js";
import { redis } from "../../../config/redis.js";
import { env } from "../../../config/env.js";
import multer from "multer";
import path from "path";
import fs from "fs/promises";
import sharp from "sharp";
import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import { fileURLToPath } from "url";
import emailService from "../../../services/emailService.js";
import { getMessage } from "../utils/messages.js";
import logger from "../../../utils/logger.js";
import { buildPublicAssetUrl } from "../../../utils/publicAssetUrl.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const resolveUploadRoot = () =>
  path.resolve(__dirname, "../../../..", env.UPLOAD_PATH || "./uploads");

class ChatService {
  constructor() {
    this.io = null;
    // Map userId -> Set(socketId) to support multi-device presence
    this.userSockets = new Map();
    // Map socketId -> userId (string) for fast disconnect cleanup
    this.socketUsers = new Map();
    this.setupFileUpload();
  }

  // Setup file upload with multer
  setupFileUpload() {
    const storage = multer.diskStorage({
      destination: async (req, file, cb) => {
        const uploadDir = path.join(resolveUploadRoot(), "wanted", "chat");
        await fs.mkdir(uploadDir, { recursive: true });
        cb(null, uploadDir);
      },
      filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
        cb(
          null,
          file.fieldname + "-" + uniqueSuffix + path.extname(file.originalname),
        );
      },
    });

    this.upload = multer({
      storage,
      limits: {
        fileSize: env.MAX_FILE_SIZE,
      },
      fileFilter: (req, file, cb) => {
        const allowedTypes = env.FALAGIYE_WANTED.ALLOWED_PHOTO_TYPES;
        if (allowedTypes.includes(file.mimetype)) {
          cb(null, true);
        } else {
          cb(new Error("Invalid file type"), false);
        }
      },
    });
  }

  // Initialize Socket.io
  initializeSocket(server) {
    this.io = new Server(server, {
      cors: {
        origin: env.CLIENT_URLS,
        methods: ["GET", "POST"],
        credentials: true,
      },
      allowEIO3: true,
      transports: ["websocket", "polling"],
    });

    // Authentication middleware
    this.io.use(async (socket, next) => {
      try {
        const token = socket.handshake.auth.token;
        const userId = await this.verifyToken(token);
        socket.userId = userId;
        next();
      } catch (error) {
        next(new Error("Authentication failed"));
      }
    });

    this.io.on("connection", (socket) => {
      this.handleConnection(socket);
    });

    logger.info("Socket.io initialized for chat service");
  }

  // Verify JWT token
  async verifyToken(token) {
    // Implement JWT verification
    const decoded = jwt.verify(token, env.JWT_SECRET);
    return decoded.id;
  }

  // Handle socket connection
  handleConnection(socket) {
    const userId = socket.userId;

    // Store socket mapping
    const userKey = userId.toString();
    if (!this.userSockets.has(userKey)) {
      this.userSockets.set(userKey, new Set());
    }
    this.userSockets.get(userKey).add(socket.id);
    this.socketUsers.set(socket.id, userKey);

    logger.info("User connected to chat", { userId: userId?.toString() });

    // Join user's chat rooms
    this.joinUserChatRooms(socket, userId);
    // Notify presence (clients show the *other* participant as online)
    void this.broadcastUserStatus(userKey, true);

    // Handle events
    socket.on("join-room", (roomId) => this.handleJoinRoom(socket, roomId));
    socket.on("leave-room", (roomId) => this.handleLeaveRoom(socket, roomId));
    socket.on("send-message", (data) => this.handleSendMessage(socket, data));
    socket.on("mark-read", (data) => this.handleMarkRead(socket, data));
    socket.on("typing", (data) => this.handleTyping(socket, data));
    socket.on("disconnect", () => this.handleDisconnect(socket));
  }

  // Join all user's chat rooms
  async joinUserChatRooms(socket, userId) {
    try {
      const chatRooms = await ChatRoom.find({
        participants: {
          $elemMatch: {
            user: userId,
            hasLeft: false,
          },
        },
      });

      chatRooms.forEach((room) => {
        socket.join(`chat:${room._id}`);
      });

      // Get unread counts
      const unreadCounts = {};
      for (const room of chatRooms) {
        unreadCounts[room._id] = await room.getUnreadCount(userId);
      }

      socket.emit("unread-counts", unreadCounts);
    } catch (error) {
      logger.error("Error joining chat rooms", { error: error.message, stack: error.stack });
    }
  }

  // Handle joining a specific room
  async handleJoinRoom(socket, roomId) {
    try {
      const userId = socket.userId;

      // Verify user is participant
      const chatRoom = await ChatRoom.findById(roomId);
      if (!chatRoom || !chatRoom.isParticipant(userId)) {
        socket.emit("error", { message: "Access denied" });
        return;
      }

      socket.join(`chat:${roomId}`);

      // Send current online presence to the joining socket.
      // This prevents "online status" being stuck until the other user reconnects.
      for (const participant of chatRoom.participants) {
        const participantUserId = participant.user.toString();
        if (participantUserId === userId.toString() || participant.hasLeft) continue;
        socket.emit("user-status", {
          userId: participantUserId,
          isOnline: this.isUserOnline(participantUserId),
        });
      }

      // Send recent messages
      const messages = await Message.find({ chatRoom: roomId })
        .sort({ createdAt: -1 })
        .limit(50)
        .populate("sender", "realName displayName");

      socket.emit("room-joined", {
        roomId,
        messages: messages.reverse(),
      });

      // Update participant's last read
      const participant = chatRoom.participants.find(
        (p) => p.user.toString() === userId.toString(),
      );
      if (participant) {
        participant.lastRead = new Date();
        await chatRoom.save();
      }
    } catch (error) {
      logger.error("Error joining room", { error: error.message, stack: error.stack });
      socket.emit("error", { message: "Failed to join room" });
    }
  }

  // Handle leaving room
  handleLeaveRoom(socket, roomId) {
    socket.leave(`chat:${roomId}`);
    socket.emit("room-left", { roomId });
  }

  isUserOnline(userId) {
    const sockets = this.userSockets.get(userId);
    return Boolean(sockets && sockets.size > 0);
  }

  async broadcastUserStatus(userId, isOnline) {
    if (!this.io) return;

    try {
      const rooms = await ChatRoom.find({
        participants: {
          $elemMatch: {
            user: userId,
            hasLeft: false,
          },
        },
      });
      rooms.forEach((room) => {
        this.io.to(`chat:${room._id}`).emit("user-status", { userId, isOnline });
      });
    } catch (error) {
      logger.error("Failed to broadcast user status", {
        error: error.message,
        stack: error.stack,
      });
    }
  }

  async sendMessage(roomId, userId, { content, type = "text", metadata = {} }) {
    const chatRoom = await ChatRoom.findById(roomId);

    if (!chatRoom || !chatRoom.isParticipant(userId)) {
      throw new Error("ACCESS_DENIED");
    }

    if (new Date() > chatRoom.expiresAt) {
      throw new Error("CHAT_EXPIRED");
    }

    const message = await Message.create({
      chatRoom: roomId,
      sender: userId,
      type,
      content,
      metadata,
    });

    await message.populate("sender", "realName displayName");

    chatRoom.lastMessageAt = new Date();
    await chatRoom.save();

    await this.sendMessageNotifications(chatRoom, message, userId);

    return message;
  }

  broadcastMessage(message) {
    if (!this.io || !message?.chatRoom) {
      return;
    }

    this.io.to(`chat:${message.chatRoom}`).emit("new-message", message);
  }

  // Handle sending message
  async handleSendMessage(socket, data) {
    try {
      const { roomId, content, type = "text", metadata = {} } = data;
      const userId = socket.userId;
      const message = await this.sendMessage(roomId, userId, {
        content,
        type,
        metadata,
      });

    } catch (error) {
      socket.emit("error", {
        message:
          error.message === "CHAT_EXPIRED"
            ? "Chat has expired"
            : "Failed to send message",
      });
    }
  }

  // Send notifications for new message
  async sendMessageNotifications(chatRoom, message, senderId) {
    try {
      const offlineParticipants = chatRoom.participants.filter((p) => {
        const sockets = this.userSockets.get(p.user.toString());
        const isOnline = sockets && sockets.size > 0;
        return (
          !isOnline &&
          p.user.toString() !== senderId.toString() &&
          !p.hasLeft
        );
      });

      for (const participant of offlineParticipants) {
        const profile = await WantedProfile.findById(
          participant.profile,
        ).populate("userId", "email");

        if (
          profile?.userId?.email &&
          profile.privacySettings.allowNotifications
        ) {
          // Send email notification
          const subject = getMessage(
            "email",
            "new_message_subject",
            profile.preferredLanguage,
          );

          await emailService.sendEmail({
            to: profile.userId.email,
            subject,
            html: this.generateNewMessageEmail(
              chatRoom,
              message,
              profile.preferredLanguage,
            ),
          });
        }
      }
    } catch (error) {
      logger.error("Error sending message notifications", { error: error.message, stack: error.stack });
    }
  }

  // Generate new message email
  generateNewMessageEmail(chatRoom, message, language) {
    const chatUrl = `${env.CLIENT_URL}/wanted/chat/${chatRoom._id}`;

    if (language === "am") {
      return `
        <div dir="ltr" style="font-family: Arial, sans-serif;">
          <h2>በፈላጊዬ ቻት ውስጥ አዲስ መልእክት</h2>
          <p>አዲስ መልእክት ደርሶዎታል። ለማየት የሚከተለውን ሊንክ ይጫኑ፡</p>
          <a href="${chatUrl}" style="background: #4F46E5; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">
            ቻት ይክፈቱ
          </a>
        </div>
      `;
    }

    return `
      <div style="font-family: Arial, sans-serif;">
        <h2>New Message in Your Falagiye Chat</h2>
        <p>You have a new message in your reconnection chat.</p>
        <a href="${chatUrl}" style="background: #4F46E5; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">
          Open Chat
        </a>
      </div>
    `;
  }

  // Handle marking messages as read
  async handleMarkRead(socket, data) {
    try {
      const { roomId, messageIds } = data;
      const userId = socket.userId;

      // Update messages
      await Message.updateMany(
        {
          _id: { $in: messageIds },
          "readBy.user": { $ne: userId },
        },
        {
          $push: {
            readBy: {
              user: userId,
              readAt: new Date(),
            },
          },
        },
      );

      // Update participant's last read in chat room
      const chatRoom = await ChatRoom.findById(roomId);
      if (chatRoom) {
        const participant = chatRoom.participants.find(
          (p) => p.user.toString() === userId.toString(),
        );
        if (participant) {
          participant.lastRead = new Date();
          await chatRoom.save();
        }
      }

      // Notify others that messages were read
      socket.to(`chat:${roomId}`).emit("messages-read", {
        userId,
        messageIds,
      });
    } catch (error) {
      logger.error("Error marking messages as read", { error: error.message, stack: error.stack });
    }
  }

  // Handle typing indicator
  handleTyping(socket, data) {
    const { roomId, isTyping } = data;
    const userId = socket.userId;

    socket.to(`chat:${roomId}`).emit("user-typing", {
      userId,
      isTyping,
    });
  }

  // Handle disconnect
  handleDisconnect(socket) {
    const userKey = this.socketUsers.get(socket.id) || socket.userId?.toString();
    this.socketUsers.delete(socket.id);

    if (!userKey) return;

    const sockets = this.userSockets.get(userKey);
    if (sockets) {
      sockets.delete(socket.id);
      if (sockets.size === 0) {
        this.userSockets.delete(userKey);
        logger.info("User disconnected from chat", { userId: userKey });
        // Notify other chat participants that this user went offline
        void this.broadcastUserStatus(userKey, false);
      }
    }
  }

  // Upload photo
  async uploadPhoto(file, userId) {
    // Optimize image
    const optimizedPath = file.path.replace(/(\.[\w]+)$/, "-optimized$1");

    await sharp(file.path)
      .resize(1920, 1920, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toFile(optimizedPath);

    // Replace original with optimized
    await fs.rename(optimizedPath, file.path);

    // Return URL
    const normalizedPath = file.path.replace(/\\/g, "/");
    const marker = "/uploads/";
    const markerIndex = normalizedPath.lastIndexOf(marker);
    const relativePath =
      markerIndex >= 0 ? normalizedPath.slice(markerIndex) : `/uploads/wanted/chat/${file.filename}`;

    // Get image dimensions
    const metadata = await sharp(file.path).metadata();

    return {
      url: buildPublicAssetUrl(relativePath),
      width: metadata.width,
      height: metadata.height,
    };
  }

  async uploadVoice(file) {
    const normalizedPath = file.path.replace(/\\/g, "/");
    const marker = "/uploads/";
    const markerIndex = normalizedPath.lastIndexOf(marker);
    const relativePath =
      markerIndex >= 0 ? normalizedPath.slice(markerIndex) : `/uploads/wanted/chat/${file.filename}`;
    return {
      url: buildPublicAssetUrl(relativePath),
      size: file.size,
      mimeType: file.mimetype,
    };
  }

  // Get chat history
  async getChatHistory(roomId, userId, page = 1, limit = 50) {
    const chatRoom = await ChatRoom.findById(roomId);
    if (!chatRoom || !chatRoom.isParticipant(userId)) {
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

  // Get user's chat rooms
  async getUserChatRooms(userId) {
    const chatRooms = await ChatRoom.find({
      participants: {
        $elemMatch: {
          user: userId,
          hasLeft: false,
        },
      },
    })
      .populate("participants.profile", "realName displayName")
      .populate({
        path: "claim",
        populate: {
          path: "post",
          select: "memoryText city year",
        },
      })
      .sort({ lastMessageAt: -1 });

    // Get last message and unread count for each room
    const roomsWithDetails = await Promise.all(
      chatRooms.map(async (room) => {
        const lastMessage = await Message.findOne({ chatRoom: room._id })
          .sort({ createdAt: -1 })
          .populate("sender", "realName");

        const unreadCount = await room.getUnreadCount(userId);

        return {
          ...room.toObject(),
          lastMessage,
          unreadCount,
        };
      }),
    );

    return roomsWithDetails;
  }

  // Leave chat room
  async leaveChatRoom(roomId, userId) {
    const chatRoom = await ChatRoom.findById(roomId);
    if (!chatRoom) {
      throw new Error("CHAT_NOT_FOUND");
    }

    const participant = chatRoom.participants.find(
      (p) => p.user.toString() === userId.toString(),
    );

    if (!participant) {
      throw new Error("NOT_PARTICIPANT");
    }

    const roomIdString = chatRoom._id.toString();
    const userIdString = userId.toString();

    if (participant.hasLeft) {
      this.removeUserSocketsFromRoom(userIdString, roomIdString);
      return {
        roomId: roomIdString,
        alreadyLeft: true,
      };
    }

    participant.hasLeft = true;
    chatRoom.lastMessageAt = new Date();
    await chatRoom.save();

    this.removeUserSocketsFromRoom(userIdString, roomIdString);

    const allParticipantsLeft = chatRoom.participants.every((p) => p.hasLeft);
    if (allParticipantsLeft) {
      await Message.deleteMany({ chatRoom: chatRoom._id });
      await ChatRoom.findByIdAndDelete(chatRoom._id);
      return {
        roomId: roomIdString,
        deleted: true,
      };
    }

    // Add system message for the remaining participant(s)
    const profile = await WantedProfile.findOne({ userId });
    const systemMessage = await Message.create({
      chatRoom: roomId,
      sender: userId,
      type: "system",
      content: `${profile?.realName || "User"} has left the chat`,
      metadata: {
        systemAction: "user_left",
      },
    });
    await systemMessage.populate("sender", "realName displayName");

    if (this.io) {
      this.io.to(`chat:${roomIdString}`).emit("new-message", systemMessage);
      this.io.to(`chat:${roomIdString}`).emit("chat-participant-left", {
        roomId: roomIdString,
        userId: userIdString,
      });
    }

    return {
      roomId: roomIdString,
      systemMessage,
    };
  }

  removeUserSocketsFromRoom(userId, roomId) {
    if (!this.io) {
      return;
    }

    const socketIds = this.userSockets.get(userId);
    if (!socketIds) {
      return;
    }

    socketIds.forEach((socketId) => {
      const socket = this.io.sockets.sockets.get(socketId);
      if (!socket) {
        return;
      }

      socket.leave(`chat:${roomId}`);
      socket.emit("chat-left", { roomId });
      socket.emit("chat-removed", { roomId });
    });
  }

  resolveUploadedFilePath(fileUrl) {
    const normalizedPath = String(fileUrl || "")
      .split("?")[0]
      .replace(/^https?:\/\/[^/]+/i, "")
      .replace(/\\/g, "/");

    const uploadPrefix = "/uploads/";
    const uploadIndex = normalizedPath.indexOf(uploadPrefix);
    let relativePath;

    if (uploadIndex >= 0) {
      relativePath = normalizedPath.slice(uploadIndex + uploadPrefix.length);
    } else if (normalizedPath.startsWith("uploads/")) {
      relativePath = normalizedPath.slice("uploads/".length);
    } else {
      return null;
    }

    const uploadRoot = resolveUploadRoot();
    const filePath = path.resolve(uploadRoot, relativePath);
    const relativeToRoot = path.relative(uploadRoot, filePath);

    if (relativeToRoot.startsWith("..") || path.isAbsolute(relativeToRoot)) {
      return null;
    }

    return filePath;
  }

  // Delete message
  async deleteMessage(messageId, userId) {
    const message = await Message.findById(messageId);
    if (!message) {
      return {
        deleted: false,
        alreadyDeleted: true,
        messageId,
      };
    }

    // Verify ownership
    if (message.sender.toString() !== userId.toString()) {
      throw new Error("UNAUTHORIZED_DELETE");
    }

    // If it's a photo, delete the file
    if ((message.type === "photo" || message.type === "voice") && message.content) {
      try {
        const filePath = this.resolveUploadedFilePath(message.content);
        if (filePath) {
          await fs.unlink(filePath).catch((e) =>
            logger.warn(`Failed to delete chat file: ${e.message}`),
          );
        }
      } catch (err) {
        logger.error("Error deleting chat media file", { error: err.message });
      }
    }

    await Message.findByIdAndDelete(messageId);

    // Broadcast deletion
    if (this.io) {
      this.io.to(`chat:${message.chatRoom}`).emit("message-deleted", {
        messageId,
        roomId: message.chatRoom.toString(),
      });
    }

    return {
      deleted: true,
      messageId,
      roomId: message.chatRoom.toString(),
    };
  }
}

export default new ChatService();
