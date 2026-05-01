import crypto from 'crypto';
import { WantedProfile } from '../models/WantedProfile.js';
import { redis } from '../../../config/redis.js';
import { env } from '../../../config/env.js';
import logger from '../../../utils/logger.js';
import SMSGatewayService from '../../../services/smsGateway.js';

class VerificationService {
  validatePhoneNumber(phoneNumber) {
    return SMSGatewayService.validatePhoneNumber(phoneNumber);
  }

  async sendPhoneVerificationCode(phoneNumber, userId) {
    try {
      const validation = this.validatePhoneNumber(phoneNumber);
      if (!validation.valid) {
        throw new Error('INVALID_PHONE');
      }

      const formattedPhone = validation.e164;
      const attemptsKey = `wanted:verify:attempts:${formattedPhone}`;
      const attempts = await redis.incr(attemptsKey);
      await redis.expire(attemptsKey, 3600);

      if (attempts > 5) {
        throw new Error('TOO_MANY_ATTEMPTS');
      }

      const code = Math.floor(100000 + Math.random() * 900000).toString();
      await redis.setex(`wanted:verify:phone:${userId}:${formattedPhone}`, 600, code);

      if (SMSGatewayService.hasConfiguredProvider()) {
        const smsResult = await SMSGatewayService.sendSMS(
          validation.number,
          this.getVerificationMessage(code, 'en'),
        );

        if (!smsResult.success) {
          throw new Error('SMS_SEND_FAILED');
        }
      } else {
        logger.info('Verification code generated without SMS delivery', {
          userId,
          phoneNumber: formattedPhone,
          code,
        });

        if (env.isProduction) {
          throw new Error('SMS_SEND_FAILED');
        }
      }

      await WantedProfile.findOneAndUpdate(
        { userId },
        { phoneNumber: formattedPhone, phoneVerified: false },
      );

      return {
        success: true,
        message: 'Verification code sent',
        expiresIn: 600,
      };
    } catch (error) {
      if (error.message === 'TOO_MANY_ATTEMPTS') {
        throw error;
      }

      if (error.message === 'INVALID_PHONE' || error.message === 'SMS_SEND_FAILED') {
        throw error;
      }

      logger.error('Failed to send verification code', {
        error: error.message,
        stack: error.stack,
        userId,
      });
      throw new Error('SMS_SEND_FAILED');
    }
  }

  getVerificationMessage(code, language = 'en') {
    if (language === 'am') {
      return `[Reunite] Your verification code is ${code}. It expires in 10 minutes.`;
    }

    return `[Reunite] Your verification code is: ${code}. This code will expire in 10 minutes.`;
  }

  async verifyPhoneCode(phoneNumber, userId, code) {
    const formattedPhone = this.formatPhoneNumber(phoneNumber);
    const storedCode = await redis.get(`wanted:verify:phone:${userId}:${formattedPhone}`);

    if (!storedCode) {
      throw new Error('CODE_EXPIRED');
    }

    if (storedCode !== code) {
      throw new Error('INVALID_CODE');
    }

    await WantedProfile.findOneAndUpdate(
      { userId },
      {
        phoneNumber: formattedPhone,
        phoneVerified: true,
      },
    );

    const trustService = (await import('./trustService.js')).default;
    await trustService.verifyPhoneNumber(userId);

    await redis.del(`wanted:verify:phone:${userId}:${formattedPhone}`);

    return {
      success: true,
      message: 'Phone number verified successfully',
    };
  }

  async generateTelegramCode(userId) {
    const code = crypto.randomBytes(16).toString('hex');
    await redis.setex(`wanted:verify:telegram:${code}`, 1800, userId.toString());
    return code;
  }

async verifyTelegram(code, telegramId) {
  logger.info('Verifying telegram code', { telegramId });
  
  // Try multiple ways to find the code
  let userId = null;
  
  // 1. Exact match
  userId = await redis.get(`wanted:verify:telegram:${code}`);
  
  // 2. Lowercase match
  if (!userId) {
    userId = await redis.get(`wanted:verify:telegram:${code.toLowerCase()}`);
  }
  
  // 3. Search all keys
  if (!userId) {
    const keys = await redis.keys('wanted:verify:telegram:*');
    for (const key of keys) {
      const storedCode = key.replace('wanted:verify:telegram:', '');
      if (storedCode.toLowerCase() === code.toLowerCase()) {
        userId = await redis.get(key);
        await redis.del(key); // Delete old key
        break;
      }
    }
  }

  if (!userId) {
    logger.warn('Telegram verification code not found');
    throw new Error('INVALID_OR_EXPIRED_CODE');
  }

  logger.info('Telegram verification code accepted', { userId });

  // Update profile
  await WantedProfile.findOneAndUpdate(
    { userId },
    { telegramId, telegramVerified: true },
    { upsert: true }
  );

  // Delete code
  await redis.del(`wanted:verify:telegram:${code}`);

  return { success: true, userId };
}

  formatPhoneNumber(phoneNumber) {
    const validation = this.validatePhoneNumber(phoneNumber);
    if (!validation.valid) {
      throw new Error('INVALID_PHONE');
    }

    return validation.e164;
  }

  async isPhoneVerified(userId) {
    const profile = await WantedProfile.findOne({ userId });
    return profile?.phoneVerified || false;
  }
}

export default new VerificationService();
