import multer from 'multer';
import path from 'path';
import fs from 'fs/promises';
import { getMessage } from '../utils/messages.js';
import { env } from '../../../config/env.js';
import crypto from 'crypto';
import logger from '../../../utils/logger.js';

/**
 * Configure multer for file uploads
 */
const storage = multer.diskStorage({
  destination: async (req, file, cb) => {
  try {
    const uploadDir = path.join(env.UPLOAD_PATH, 'wanted', 'chat');
    await fs.mkdir(uploadDir, { recursive: true });
    cb(null, uploadDir);
  } catch (error) {
    cb(error);
  }
},
  filename: (req, file, cb) => {
    const uniqueSuffix = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
    const ext = path.extname(file.originalname);
    cb(null, `chat-${uniqueSuffix}${ext}`);
  },
});

/**
 * File filter for images only
 */
const imageFilter = (req, file, cb) => {
  const allowedTypes = env.FALAGIYE_WANTED?.ALLOWED_PHOTO_TYPES || [
    'image/jpeg',
    'image/png',
    'image/webp',
  ];

  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    const lang = req.preferredLanguage || 'en';
    cb(new Error(
      lang === 'am'
        ? 'የማይደገፍ የፋይል አይነት። JPEG፣ PNG ወይም WEBP ብቻ ይፈቀዳል።'
        : 'Invalid file type. Only JPEG, PNG, and WEBP are allowed.'
    ), false);
  }
};

/**
 * Multer instance for chat photos
 */
export const chatUpload = multer({
  storage,
  fileFilter: imageFilter,
  limits: {
    fileSize: env.MAX_FILE_SIZE || 5 * 1024 * 1024, // 5MB default
    files: 1,
  },
});

/**
 * Multer instance for profile photos
 */
const profileStorage = multer.diskStorage({
  destination: async (req, file, cb) => {
    try {
      const uploadDir = path.join(env.UPLOAD_PATH, 'wanted', 'profiles');
      await fs.mkdir(uploadDir, { recursive: true });
      cb(null, uploadDir);
    } catch (error) {
      cb(error);
    }
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
    const ext = path.extname(file.originalname);
    cb(null, `profile-${uniqueSuffix}${ext}`);
  },
});

export const profileUpload = multer({
  storage: profileStorage,
  fileFilter: imageFilter,
  limits: {
    fileSize: 2 * 1024 * 1024, // 2MB for profile pictures
    files: 1,
  },
});

/**
 * Handle upload errors
 */
export const handleUploadError = (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const lang = req.preferredLanguage || 'en';

    let message;
    if (err.code === 'LIMIT_FILE_SIZE') {
      const maxSizeMB = (env.MAX_FILE_SIZE || 5 * 1024 * 1024) / (1024 * 1024);
      message = lang === 'am'
        ? `ፋይሉ ከ${maxSizeMB}MB መብለጥ የለበትም።`
        : `File size cannot exceed ${maxSizeMB}MB.`;
    } else if (err.code === 'LIMIT_FILE_COUNT') {
      message = lang === 'am'
        ? 'አንድ ፋይል ብቻ መላክ ይቻላል።'
        : 'Only one file can be uploaded at a time.';
    } else {
      message = err.message;
    }

    return res.status(400).json({
      success: false,
      message,
      code: err.code,
    });
  }

  if (err) {
    return res.status(400).json({
      success: false,
      message: err.message,
    });
  }

  next();
};


export const cleanupOldUploads = async (daysOld = 30) => {
  try {
    const uploadBaseDir = path.join(env.UPLOAD_PATH, 'wanted', 'chat');
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysOld);

    const dateDirs = await fs.readdir(uploadBaseDir);
    
    for (const dateDir of dateDirs) {
      const dirDate = new Date(dateDir);
      if (dirDate < cutoffDate) {
        const fullPath = path.join(uploadBaseDir, dateDir);
        await fs.rm(fullPath, { recursive: true, force: true });
        logger.info('Cleaned up old uploads', { dateDir });
      }
    }
  } catch (error) {
    logger.error('Error cleaning up uploads', { error: error.message, stack: error.stack });
  }
};
