import chatService from "../services/chatService.js";
import { getMessage } from "../utils/messages.js";

class ChatController {
  // Get user's chat rooms
  async getChatRooms(req, res) {
    try {
      const userId = req.user.id;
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
      const userId = req.user.id;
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
      const userId = req.user.id;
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

  async sendMessage(req, res) {
    try {
      const { roomId } = req.params;
      const { content, type, metadata } = req.body;
      const userId = req.user.id;
      const preferredLanguage = req.preferredLanguage;

      const message = await chatService.sendMessage(roomId, userId, {
        content,
        type,
        metadata,
      });

      chatService.broadcastMessage(message);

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
      const userId = req.user.id;
      const preferredLanguage = req.user.preferredLanguage || "en";

      await chatService.leaveChatRoom(roomId, userId);

      res.json({
        success: true,
        message: "Left chat successfully",
      });
    } catch (error) {
      this.handleError(error, res, req.user?.preferredLanguage);
    }
  }

  // Error handler
  handleError(error, res, preferredLanguage = "en") {
    console.error("Chat Controller Error:", error);

    const errorMap = {
      ACCESS_DENIED: { status: 403, key: "chat_not_authorized" },
      CHAT_NOT_FOUND: { status: 404, key: "chat_not_found" },
      CHAT_EXPIRED: { status: 400, key: "chat_expired" },
      NOT_PARTICIPANT: { status: 403, key: "not_participant" },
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
