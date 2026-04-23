import axios from "axios";
import "dotenv/config";
class FacebookService {
  constructor() {
    this.accessToken = process.env.FACEBOOK_ACCESS_TOKEN;
    this.pageId = process.env.FACEBOOK_PAGE_ID;
    this.apiVersion = "v22.0";
    this.baseURL = `https://graph.facebook.com/${this.apiVersion}`;

    console.log(
      this.accessToken && this.pageId
        ? "✅ Facebook Service Ready"
        : "⚠️ Facebook not configured",
    );
  }

  /**
   * Post text message to Facebook page
   */
  async postTextMessage(message) {
    if (!this.accessToken || !this.pageId) {
      console.warn("Facebook not configured");
      return { success: false, error: "Facebook not configured" };
    }

    try {
      const response = await axios.post(
        `${this.baseURL}/${this.pageId}/feed`,
        {
          message: message,
          access_token: this.accessToken,
        },
        {
          headers: {
            "Content-Type": "application/json",
          },
          timeout: 15000,
        },
      );

      console.log(`📘 Facebook post created: ${response.data.id}`);
      return {
        success: true,
        postId: response.data.id,
      };
    } catch (error) {
      const errorData = error.response?.data?.error;
      console.error(
        "Facebook post error:",
        errorData?.message || error.message,
      );

      return {
        success: false,
        error: errorData?.message || error.message,
        code: errorData?.code,
      };
    }
  }

  /**
   * Post photo to Facebook page
   */
  async postPhotoMessage(photoUrl, message = "") {
    if (!this.accessToken || !this.pageId) {
      console.warn("Facebook not configured");
      return { success: false, error: "Facebook not configured" };
    }

    try {
      const response = await axios.post(
        `${this.baseURL}/${this.pageId}/photos`,
        {
          url: photoUrl,
          message: message,
          access_token: this.accessToken,
        },
        {
          headers: {
            "Content-Type": "application/json",
          },
          timeout: 15000,
        },
      );

      console.log(`📘 Facebook photo post created: ${response.data.id}`);
      return {
        success: true,
        postId: response.data.post_id,
        photoId: response.data.id,
      };
    } catch (error) {
      const errorData = error.response?.data?.error;
      console.error(
        "Facebook photo post error:",
        errorData?.message || error.message,
      );

      return {
        success: false,
        error: errorData?.message || error.message,
        code: errorData?.code,
      };
    }
  }

  /**
   * Broadcast message to Facebook page
   */
  async broadcastMessage(message, caseId, language = "en") {
    // For Facebook, we post to the configured page
    // In a real implementation, you might want to post to multiple pages or groups

    const result = await this.postTextMessage(message);

    return {
      success: result.success,
      results: [result],
    };
  }

  /**
   * Get page info
   */
  async getPageInfo() {
    if (!this.accessToken || !this.pageId) {
      return { success: false, error: "Facebook not configured" };
    }

    try {
      const response = await axios.get(`${this.baseURL}/${this.pageId}`, {
        params: {
          fields: "name,category,about",
          access_token: this.accessToken,
        },
        timeout: 10000,
      });

      return {
        success: true,
        page: response.data,
      };
    } catch (error) {
      const errorData = error.response?.data?.error;
      console.error(
        "Facebook page info error:",
        errorData?.message || error.message,
      );

      return {
        success: false,
        error: errorData?.message || error.message,
      };
    }
  }
}

export default new FacebookService();
