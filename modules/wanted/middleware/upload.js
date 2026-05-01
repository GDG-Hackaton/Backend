import multer from 'multer';
import path from 'path';
import fs, { promises as fsPromises } from 'fs';
import { fileURLToPath } from 'url';
import { getMessage } from '../utils/messages.js';
import { env } from '../../../config/env.js';
import crypto from 'crypto';
import logger from '../../../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const resolveUploadRoot = () =>
  path.resolve(__dirname, '../../../..', env.UPLOAD_PATH || './uploads');

/**
 * Configure multer for file uploads
 */
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    try {
      const isProfilePhoto = ['avatar', 'identityPhoto'].includes(file.fieldname);
      const subDir = isProfilePhoto ? 'profiles' : path.join('chat', new Date().toISOString().split('T')[0]);
      
      const uploadDir = path.join(resolveUploadRoot(), 'wanted', subDir);
      
      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
      }
      cb(null, uploadDir);
    } catch (error) {
      cb(error);
    }
  },
  filename: (req, file, cb) => {
    const isAvatar = file.fieldname === 'avatar';
    const isIdentityPhoto = file.fieldname === 'identityPhoto';
    const uniqueSuffix = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
    const ext = path.extname(file.originalname);
    const prefix = isAvatar ? 'avatar' : isIdentityPhoto ? 'identity' : 'chat';
    cb(null, `${prefix}-${uniqueSuffix}${ext}`);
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

const audioFilter = (req, file, cb) => {
  const allowedTypes = [
    'audio/webm',
    'audio/ogg',
    'audio/mp4',
    'audio/mpeg',
    'audio/wav',
  ];
  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
    return;
  }
  cb(new Error('Invalid audio type'), false);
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

export const avatarUpload = multer({
  storage,
  fileFilter: imageFilter,
  limits: {
    fileSize: 2 * 1024 * 1024, // 2MB for avatars
    files: 1,
  },
});

export const identityPhotoUpload = multer({
  storage,
  fileFilter: imageFilter,
  limits: {
    fileSize: 4 * 1024 * 1024, // 4MB for identity photos
    files: 1,
  },
});

export const profileUpload = avatarUpload;

export const chatVoiceUpload = multer({
  storage,
  fileFilter: audioFilter,
  limits: {
    fileSize: 10 * 1024 * 1024,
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
      const fieldSizeLimits = {
        avatar: 2,
        identityPhoto: 4,
        photo: (env.MAX_FILE_SIZE || 5 * 1024 * 1024) / (1024 * 1024),
        voice: 10,
      };
      const maxSizeMB =
        fieldSizeLimits[err.field] || (env.MAX_FILE_SIZE || 5 * 1024 * 1024) / (1024 * 1024);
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

/**
 * Clean up old uploaded files (can be run as cron job)
 */
export const cleanupOldUploads = async (daysOld = 30) => {
  try {
    const uploadBaseDir = path.join(resolveUploadRoot(), 'wanted', 'chat');
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysOld);

    const dateDirs = await fsPromises.readdir(uploadBaseDir);
    
    for (const dateDir of dateDirs) {
      const dirDate = new Date(dateDir);
      if (dirDate < cutoffDate) {
        const fullPath = path.join(uploadBaseDir, dateDir);
        await fsPromises.rm(fullPath, { recursive: true, force: true });
        logger.info('Cleaned up old uploads', { dateDir });
      }
    }
  } catch (error) {
    logger.error('Error cleaning up uploads', { error: error.message, stack: error.stack });
  }
};
