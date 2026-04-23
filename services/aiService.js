import axios from "axios";
import FormData from "form-data";
import fs from "fs";
import { logger } from "../utils/logger.js";

class AIService {
  constructor() {
    this.baseURL = process.env.AI_SERVICE_URL || "http://127.0.0.1:8000";
  }

  async buildFormData(input, fieldName = "file") {
    const formData = new FormData();
    if (!input) {
      throw new Error("No image input provided");
    }

    let imageUrl;
    let imageDataBase64;

    if (typeof input === "string") {
      imageUrl = input;
    } else if (typeof input === "object") {
      imageUrl = input.imageUrl;
      imageDataBase64 = input.imageDataBase64 || input.imageData;
    }

    if (imageDataBase64 && imageDataBase64.startsWith("data:")) {
      imageDataBase64 = imageDataBase64.split(",")[1];
    }

    if (imageDataBase64) {
      const buffer = Buffer.from(imageDataBase64, "base64");
      formData.append(fieldName, buffer, {
        filename: `${fieldName}.jpg`,
        contentType: "image/jpeg",
      });
      return formData;
    }

    if (imageUrl) {
      if (imageUrl.startsWith("/") || imageUrl.includes(":\\")) {
        formData.append(fieldName, fs.createReadStream(imageUrl));
        return formData;
      }

      const response = await axios.get(imageUrl, { responseType: "stream" });
      formData.append(fieldName, response.data);
      return formData;
    }

    throw new Error("Unsupported image input format");
  }

  async postToService(path, formData) {
    const response = await axios.post(`${this.baseURL}${path}`, formData, {
      headers: {
        ...formData.getHeaders(),
      },
    });
    return response.data;
  }

  async analyzeFace(input) {
    try {
      const formData = await this.buildFormData(input, "file");
      return await this.postToService("/analyze", formData);
    } catch (error) {
      logger.error("AI Analysis error:", error.message);
      return null;
    }
  }

  async getEmbedding(input) {
    try {
      const formData = await this.buildFormData(input, "file");
      return await this.postToService("/search", formData);
    } catch (error) {
      logger.error("AI Embedding error:", error.message);
      return null;
    }
  }

  async indexFace(caseId, input) {
    try {
      const formData = await this.buildFormData(input, "file");
      return await this.postToService(`/index?case_id=${caseId}`, formData);
    } catch (error) {
      logger.error("AI Indexing error:", error.message);
      return null;
    }
  }

  async verifyFaces(input1, input2) {
    try {
      const formData = new FormData();
      const file1 = await this.buildFormData(input1, "file1");
      const file2 = await this.buildFormData(input2, "file2");
      for (const [key, value] of file1) {
        formData.append(key, value);
      }
      for (const [key, value] of file2) {
        formData.append(key, value);
      }
      return await this.postToService("/verify", formData);
    } catch (error) {
      logger.error("AI Verification error:", error.message);
      return { verified: false, distance: 1.0 };
    }
  }
}

export const aiService = new AIService();
