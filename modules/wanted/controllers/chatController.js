import chatService from "../services/chatService.js";
import { getMessage } from "../utils/messages.js";
import logger from "../../../utils/logger.js";

class ChatController {
  constructor() {
    this.getChatRooms = this.getChatRooms.bind(this);
    this.getChatHistory = this.getChatHistory.bind(this);
    this.uploadPhoto = this.uploadPhoto.bind(this);
    this.uploadVoice = this.uploadVoice.bind(this);
    this.sendMessage = this.sendMessage.bind(this);
    this.deleteMessage = this.deleteMessage.bind(this);
    this.leaveChatRoom = this.leaveChatRoom.bind(this);
    this.handleError = this.handleError.bind(this);
    this.getUserIdOrReject = this.getUserIdOrReject.bind(this);
  }

  // Delete message
  async deleteMessage(req, res) {
    try {
      const { messageId } = req.params;
      const userId = this.getUserIdOrReject(req, res);
      if (!userId) return;

      const result = await chatService.deleteMessage(messageId, userId);

      res.json({
        success: true,
        message: "Message deleted successfully",
        data: result,
      });
    } catch (error) {
      this.handleError(error, res, req.user?.preferredLanguage);
    }
  }

  getUserIdOrReject(req, res) {
    if (!req.user?.id) {
      res.status(401).json({
        success: false,
        message: "Authentication required",
      });
      return null;
    }

    return req.user.id;
  }

  // Get user's chat rooms
  async getChatRooms(req, res) {
    try {
      const userId = this.getUserIdOrReject(req, res);
      if (!userId) return;
      const preferredLanguage = req.user.preferredLanguage || "en";

      const rooms = await chatService.getUserChatRooms(userId);

      res.json({
        success: true,
        data: rooms,
      });
    } catch (error) {
      this.handleError(error, res, req.user?.preferredLanguage);
    }
  }

  // Get chat history
  async getChatHistory(req, res) {
    try {
      const { roomId } = req.params;
      const userId = this.getUserIdOrReject(req, res);
      if (!userId) return;
      const { page = 1, limit = 50 } = req.query;
      const preferredLanguage = req.user.preferredLanguage || "en";

      const messages = await chatService.getChatHistory(
        roomId,
        userId,
        parseInt(page),
        parseInt(limit),
      );

      res.json({
        success: true,
        data: messages,
      });
    } catch (error) {
      this.handleError(error, res, req.user?.preferredLanguage);
    }
  }

  // Upload photo
  async uploadPhoto(req, res) {
    try {
      const userId = this.getUserIdOrReject(req, res);
      if (!userId) return;
      const preferredLanguage = req.user.preferredLanguage || "en";

      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: "No file uploaded",
        });
      }

      const photoData = await chatService.uploadPhoto(req.file, userId);

      res.json({
        success: true,
        data: photoData,
      });
    } catch (error) {
      this.handleError(error, res, req.user?.preferredLanguage);
    }
  }

  async uploadVoice(req, res) {
    try {
      const userId = this.getUserIdOrReject(req, res);
      if (!userId) return;

      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: "No voice file uploaded",
        });
      }

      const voiceData = await chatService.uploadVoice(req.file, userId);
      res.json({
        success: true,
        data: voiceData,
      });
    } catch (error) {
      this.handleError(error, res, req.user?.preferredLanguage);
    }
  }

  async sendMessage(req, res) {
    try {
      const { roomId } = req.params;
      const { content, type, metadata } = req.body;
      const userId = this.getUserIdOrReject(req, res);
      if (!userId) return;
      const preferredLanguage = req.preferredLanguage;

      const message = await chatService.sendMessage(roomId, userId, {
        content,
        type,
        metadata,
      });

    //   chatService.broadcastMessage(message);

      res.json({
        success: true,
        data: message,
      });
    } catch (error) {
      this.handleError(error, res, req.preferredLanguage);
    }
  }

  // Leave chat room
  async leaveChatRoom(req, res) {
    try {
      const { roomId } = req.params;
      const userId = this.getUserIdOrReject(req, res);
      if (!userId) return;
      const preferredLanguage = req.user.preferredLanguage || "en";

      const result = await chatService.leaveChatRoom(roomId, userId);

      res.json({
        success: true,
        message: "Left chat successfully",
        data: result,
      });
    } catch (error) {
      this.handleError(error, res, req.user?.preferredLanguage);
    }
  }

  // Error handler
  handleError(error, res, preferredLanguage = "en") {
    logger.error("Chat controller error", {
      error: error.message,
      stack: error.stack,
    });

    const errorMap = {
      ACCESS_DENIED: { status: 403, key: "chat_not_authorized" },
      CHAT_NOT_FOUND: { status: 404, key: "chat_not_found" },
      CHAT_EXPIRED: { status: 400, key: "chat_expired" },
      NOT_PARTICIPANT: { status: 403, key: "not_participant" },
      MESSAGE_NOT_FOUND: { status: 404, key: "message_not_found" },
      UNAUTHORIZED_DELETE: { status: 403, key: "unauthorized_delete" },
    };

    const mapped = errorMap[error.message];
    if (mapped) {
      return res.status(mapped.status).json({
        success: false,
        message: getMessage("error", mapped.key, preferredLanguage),
      });
    }

    res.status(500).json({
      success: false,
      message: getMessage("error", "server_error", preferredLanguage),
    });
  }
}

export default new ChatController();
