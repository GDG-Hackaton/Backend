import { wantedBot } from './wanted/index.js';
import { env } from '../config/env.js';
import logger from '../utils/logger.js';

let botInstance = null;

export const initTelegramBot = async () => {
  try {
    if (botInstance) {
      return botInstance;
    }

    if (!env.TELEGRAM_ENABLED || !wantedBot) {
      logger.warn('TELEGRAM_BOT_TOKEN not set. Telegram bot will not start.');
      return null;
    }

    botInstance = wantedBot;

    if (env.isProduction && env.TELEGRAM_WEBHOOK_URL) {
      const webhookUrl = `${env.TELEGRAM_WEBHOOK_URL}/telegram/webhook`;

      await botInstance.telegram.setWebhook(webhookUrl, {
        secret_token: env.TELEGRAM_WEBHOOK_SECRET,
      });

      logger.info('Telegram bot webhook configured', { webhookUrl });
    } else {
      await botInstance.launch();
      logger.info('Telegram bot started in polling mode');
    }

    return botInstance;
  } catch (error) {
    logger.error('Failed to initialize Telegram bot', {
      error: error.message,
      stack: error.stack,
    });
    botInstance = null;
    return null;
  }
};

export const getBot = () => botInstance;

export const handleWebhook = async (req, res) => {
  try {
    const secretToken = req.headers['x-telegram-bot-api-secret-token'];

    if (env.TELEGRAM_WEBHOOK_SECRET && secretToken !== env.TELEGRAM_WEBHOOK_SECRET) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    if (!botInstance) {
      return res.status(503).json({ error: 'Bot not initialized' });
    }

    await botInstance.handleUpdate(req.body, res);
  } catch (error) {
    logger.error('Telegram webhook error', { error: error.message, stack: error.stack });
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const stopTelegramBot = async () => {
  if (botInstance) {
    await botInstance.stop();
    logger.info('Telegram bot stopped');
    botInstance = null;
  }
};

export default { initTelegramBot, getBot, handleWebhook, stopTelegramBot };
