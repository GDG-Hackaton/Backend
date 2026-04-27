import axios from "axios";
import FormData from "form-data";
import fs from "fs";
import path from "path";
import { logger } from "../utils/logger.js";

class AIService {
  constructor() {
    this.baseURL = process.env.AI_SERVICE_URL || "http://127.0.0.1:8000";
  }

  async resolveFilePayload(input, fieldName = "file") {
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
      return {
        value: buffer,
        options: {
        filename: `${fieldName}.jpg`,
        contentType: "image/jpeg",
        },
      };
    }

    if (imageUrl) {
      if (imageUrl.startsWith("/") || imageUrl.includes(":\\")) {
        return {
          value: fs.createReadStream(imageUrl),
          options: {
            filename: path.basename(imageUrl),
          },
        };
      }

      const response = await axios.get(imageUrl, { responseType: "stream" });
      return {
        value: response.data,
        options: {
          filename: `${fieldName}.jpg`,
          contentType: response.headers["content-type"] || "image/jpeg",
        },
      };
    }

    throw new Error("Unsupported image input format");
  }

  async buildFormData(input, fieldName = "file") {
    const formData = new FormData();
    const payload = await this.resolveFilePayload(input, fieldName);
    formData.append(fieldName, payload.value, payload.options);
    return formData;
  }

  async appendInputToFormData(formData, input, fieldName = "file") {
    const payload = await this.resolveFilePayload(input, fieldName);
    formData.append(fieldName, payload.value, payload.options);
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
      await this.appendInputToFormData(formData, input1, "file1");
      await this.appendInputToFormData(formData, input2, "file2");
      return await this.postToService("/verify", formData);
    } catch (error) {
      logger.error("AI Verification error:", error.message);
      return { verified: false, distance: 1.0 };
    }
  }
}

export const aiService = new AIService();
