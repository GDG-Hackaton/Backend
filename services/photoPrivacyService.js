import { logger } from "../utils/logger.js";
import sharp from "sharp";
import crypto from "crypto";

class PhotoPrivacyService {
  constructor() {
    this.version = "2.0.0 (blur-only backend)";
  }

  /**
   * Blur faces using provided bounding boxes
   * @param {Buffer} imageBuffer
   * @param {Array} boxes [{ x, y, width, height }]
   * @param {Object} options
   */
  async blurFaces(imageBuffer, boxes = [], options = {}) {
    try {
      const { blurRadius = 20, quality = 80, format = "jpeg" } = options;

      const metadata = await sharp(imageBuffer).metadata();

      logger.info("Photo privacy processing requested", {
        imageSize: imageBuffer.length,
        faceCount: boxes.length,
        options: { blurRadius, quality, format },
      });

      let processedBuffer = imageBuffer;

      if (boxes.length > 0) {
        const overlays = [];

        for (const box of boxes) {
          const width = Math.max(1, Math.round(box.width));
          const height = Math.max(1, Math.round(box.height));
          const left = Math.max(0, Math.round(box.x));
          const top = Math.max(0, Math.round(box.y));

          const blurredFace = await sharp(imageBuffer)
            .extract({ left, top, width, height })
            .blur(blurRadius)
            .toBuffer();

          overlays.push({
            input: blurredFace,
            left,
            top,
          });
        }

        processedBuffer = await sharp(imageBuffer)
          .composite(overlays)
          .toFormat(format, { quality })
          .toBuffer();
      }

      return {
        buffer: processedBuffer,
        originalSize: imageBuffer.length,
        processedSize: processedBuffer.length,
        format: metadata.format || this.detectImageFormat(imageBuffer),
        width: metadata.width || null,
        height: metadata.height || null,
        privacyApplied: boxes.length > 0,
        faceCount: boxes.length,
      };
    } catch (error) {
      logger.error("Failed to blur faces:", error);
      throw new Error("Photo privacy processing failed");
    }
  }

  /**
   * Just checks if boxes exist (frontend handles detection)
   */
  async containsFaces(input = []) {
    if (Buffer.isBuffer(input)) {
      // Backend does not run heavyweight face detection to avoid tfjs-node dependency.
      // Frontend can send detected face boxes for deterministic privacy handling.
      const metadata = await sharp(input).metadata();
      return {
        hasFaces: false,
        faceCount: 0,
        confidence: 0,
        mode: "frontend-assisted",
        recommendation:
          "Provide faceBoxes from client-side detector for reliable privacy checks.",
        image: {
          width: metadata.width || 0,
          height: metadata.height || 0,
          format: metadata.format || "unknown",
          signature: crypto
            .createHash("sha1")
            .update(input)
            .digest("hex")
            .slice(0, 16),
        },
      };
    }

    const boxes = Array.isArray(input) ? input : [];
    return {
      hasFaces: boxes.length > 0,
      faceCount: boxes.length,
      confidence: boxes.length > 0 ? 1 : 0,
      mode: "frontend-assisted",
    };
  }

  getStats() {
    return {
      version: this.version,
      backend: "sharp-only",
      capabilities: ["region-blur"],
    };
  }

  detectImageFormat(buffer) {
    if (buffer.length < 4) return "unknown";
    const header = buffer.slice(0, 4);

    if (header[0] === 0xff && header[1] === 0xd8) return "jpeg";
    if (header[0] === 0x89 && header[1] === 0x50) return "png";
    if (header[0] === 0x47 && header[1] === 0x49) return "gif";
    if (header[0] === 0x42 && header[1] === 0x4d) return "bmp";

    return "unknown";
  }
}

// Export singleton
export const photoPrivacyService = new PhotoPrivacyService();
