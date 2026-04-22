import { WantedProfile } from '../models/WantedProfile.js';
import verificationService from '../services/verificationService.js';
import { getMessage } from '../utils/messages.js';
import { env } from '../../../config/env.js';
import logger from '../../../utils/logger.js';

class VerificationController {
  async sendPhoneCode(req, res) {
    try {
      const { phoneNumber } = req.body;
      const userId = req.user.id;
      const preferredLanguage = req.preferredLanguage;
      const phoneRegex = /^\+?[1-9]\d{1,14}$/;

      if (!phoneRegex.test(phoneNumber)) {
        return res.status(400).json({
          success: false,
          message: getMessage('validation', 'invalid_phone', preferredLanguage),
        });
      }

      const profile = await WantedProfile.findOne({ userId });

      if (profile?.phoneVerified) {
        return res.status(400).json({
          success: false,
          message: getMessage('error', 'phone_already_verified', preferredLanguage),
        });
      }

      const result = await verificationService.sendPhoneVerificationCode(phoneNumber, userId);

      return res.json({
        success: true,
        message:
          preferredLanguage === 'am'
            ? 'á‹¨áˆ›áˆ¨áŒ‹áŒˆáŒ« áŠ®á‹µ á‰ áŠ¤áˆµáŠ¤áˆáŠ¤áˆµ á‰°áˆáŠ³áˆ'
            : 'Verification code sent via SMS',
        data: {
          expiresIn: result.expiresIn,
        },
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage);
    }
  }

  async verifyPhoneCode(req, res) {
    try {
      const { phoneNumber, code } = req.body;
      const preferredLanguage = req.preferredLanguage;

      if (!code || code.length !== 6) {
        return res.status(400).json({
          success: false,
          message: getMessage('error', 'invalid_verification_code', preferredLanguage),
        });
      }

      const result = await verificationService.verifyPhoneCode(phoneNumber, req.user.id, code);

      return res.json({
        success: true,
        message: getMessage('success', 'phone_verified', preferredLanguage),
        data: result,
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage);
    }
  }

  async generateTelegramCode(req, res) {
    try {
      const userId = req.user.id;
      const preferredLanguage = req.preferredLanguage;
      const profile = await WantedProfile.findOne({ userId });

      if (profile?.telegramVerified) {
        return res.status(400).json({
          success: false,
          message:
            preferredLanguage === 'am'
              ? 'á‰´áˆŒáŒáˆ«áˆ áŠ áˆµá‰€á‹µáˆž á‰°áˆ¨áŒ‹áŒáŒ§áˆ'
              : 'Telegram already verified',
        });
      }

      const code = await verificationService.generateTelegramCode(userId);

      return res.json({
        success: true,
        message:
          preferredLanguage === 'am'
            ? 'á‹¨á‰´áˆŒáŒáˆ«áˆ áˆ›áˆ¨áŒ‹áŒˆáŒ« áŠ®á‹µ á‰°áˆáŒ¥áˆ¯áˆ'
            : 'Telegram verification code generated',
        data: {
          code,
          botUsername: env.TELEGRAM_BOT_USERNAME,
          expiresIn: 1800,
        },
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage);
    }
  }

  async getVerificationStatus(req, res) {
    try {
      const profile = req.wantedProfile;

      return res.json({
        success: true,
        data: {
          phoneVerified: profile.phoneVerified || false,
          telegramVerified: profile.telegramVerified || false,
          phoneNumber: profile.phoneNumber
            ? `${profile.phoneNumber.slice(0, 6)}****${profile.phoneNumber.slice(-2)}`
            : null,
        },
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage);
    }
  }

  async resendPhoneCode(req, res) {
    try {
      const userId = req.user.id;
      const preferredLanguage = req.preferredLanguage;
      const profile = await WantedProfile.findOne({ userId });

      if (!profile?.phoneNumber) {
        return res.status(400).json({
          success: false,
          message:
            preferredLanguage === 'am'
              ? 'áˆáŠ•áˆ áˆµáˆáŠ­ á‰áŒ¥áˆ­ áŠ áˆá‰°áŒˆáŠ˜áˆ'
              : 'No phone number found',
        });
      }

      if (profile.phoneVerified) {
        return res.status(400).json({
          success: false,
          message: getMessage('error', 'phone_already_verified', preferredLanguage),
        });
      }

      const result = await verificationService.sendPhoneVerificationCode(profile.phoneNumber, userId);

      return res.json({
        success: true,
        message: preferredLanguage === 'am' ? 'áŠ®á‹µ áŠ¥áŠ•á‹°áŒˆáŠ“ á‰°áˆáŠ³áˆ' : 'Code resent successfully',
        data: result,
      });
    } catch (error) {
      return this.handleError(error, res, req.preferredLanguage);
    }
  }

  handleError(error, res, preferredLanguage = 'en') {
    logger.error('Verification controller error', { error: error.message, stack: error.stack });

    const errorMap = {
      TOO_MANY_ATTEMPTS: {
        status: 429,
        message:
          preferredLanguage === 'am'
            ? 'á‰ áŒ£áˆ á‰¥á‹™ áˆ™áŠ¨áˆ«á‹Žá‰½á¢ áŠ¥á‰£áŠ­á‹Ž á‰†á‹­á‰°á‹ á‹­áˆžáŠ­áˆ©á¢'
            : 'Too many attempts. Please try again later.',
      },
      SMS_SEND_FAILED: {
        status: 500,
        message: preferredLanguage === 'am' ? 'áŠ¤áˆµáŠ¤áˆáŠ¤áˆµ áˆ˜áˆ‹áŠ­ áŠ áˆá‰°áˆ³áŠ«áˆá¢' : 'Failed to send SMS.',
      },
      CODE_EXPIRED: {
        status: 400,
        message: getMessage('error', 'invalid_verification_code', preferredLanguage),
      },
      INVALID_CODE: {
        status: 400,
        message: getMessage('error', 'invalid_verification_code', preferredLanguage),
      },
      INVALID_OR_EXPIRED_CODE: {
        status: 400,
        message: getMessage('error', 'invalid_verification_code', preferredLanguage),
      },
    };

    const mapped = errorMap[error.message];

    if (mapped) {
      return res.status(mapped.status).json({
        success: false,
        message: mapped.message,
      });
    }

    return res.status(500).json({
      success: false,
      message: getMessage('error', 'server_error', preferredLanguage),
    });
  }
}

export default new VerificationController();
