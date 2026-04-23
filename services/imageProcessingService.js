import sharp from "sharp";

class ImageProcessingService {
  async preprocessForAI(imageBuffer, options = {}) {
    const {
      maxWidth = 1600,
      maxHeight = 1600,
      normalize = true,
      sharpen = true,
      toFormat = "jpeg",
      quality = 85,
    } = options;

    let pipeline = sharp(imageBuffer).rotate();

    if (normalize) {
      pipeline = pipeline.normalize();
    }

    if (sharpen) {
      pipeline = pipeline.sharpen();
    }

    pipeline = pipeline.resize({
      width: maxWidth,
      height: maxHeight,
      fit: "inside",
      withoutEnlargement: true,
    });

    const buffer = await pipeline.toFormat(toFormat, { quality }).toBuffer();
    const metadata = await sharp(buffer).metadata();
    return {
      buffer,
      metadata: {
        width: metadata.width,
        height: metadata.height,
        format: metadata.format,
        size: buffer.length,
      },
    };
  }

  async preprocessForOCR(imageBuffer) {
    const buffer = await sharp(imageBuffer)
      .rotate()
      .grayscale()
      .normalize()
      .sharpen()
      .threshold(150)
      .png()
      .toBuffer();

    return { buffer };
  }

  async computeQualityMetrics(imageBuffer) {
    const processor = sharp(imageBuffer);
    const metadata = await processor.metadata();
    const stats = await processor.stats();

    const rgbChannels = stats.channels.slice(0, 3);
    const brightness =
      rgbChannels.length > 0
        ? rgbChannels.reduce((sum, channel) => sum + channel.mean, 0) /
          rgbChannels.length
        : 0;
    const contrast =
      rgbChannels.length > 0
        ? rgbChannels.reduce((sum, channel) => sum + channel.stdev, 0) /
          rgbChannels.length
        : 0;

    return {
      width: metadata.width || 0,
      height: metadata.height || 0,
      format: metadata.format || "unknown",
      bytes: imageBuffer.length,
      brightness: Math.round(brightness),
      contrast: Number(contrast.toFixed(2)),
      isLikelyReadable: brightness > 35 && brightness < 220 && contrast > 20,
    };
  }
}

export const imageProcessingService = new ImageProcessingService();
