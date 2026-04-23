import { wantedBot } from './wanted/index.js';
import { env } from '../config/env.js';
import logger from '../utils/logger.js';

let botInstance = null;

export const initTelegramBot = async () => {
  try {
    if (botInstance) return botInstance;

    if (!env.TELEGRAM_ENABLED || !wantedBot) {
      logger.warn('Telegram bot is disabled or wantedBot instance is missing.');
      return null;
    }

    botInstance = wantedBot;

    // 1. ALWAYS delete webhook first to avoid 409 Conflicts
    // This is the most common reason for the server "hanging" on bot start
    await botInstance.telegram.deleteWebhook({ drop_pending_updates: true });
    logger.info('Existing Telegram webhooks cleared');

    if (env.isProduction && env.TELEGRAM_WEBHOOK_URL) {
      // PRODUCTION: WEBHOOK MODE
      const webhookUrl = `${env.TELEGRAM_WEBHOOK_URL}/telegram/webhook`;

      await botInstance.telegram.setWebhook(webhookUrl, {
        secret_token: env.TELEGRAM_WEBHOOK_SECRET,
      });

      logger.info('Telegram bot webhook configured', { webhookUrl });
    } else {
      // DEVELOPMENT: POLLING MODE
      // We don't 'await' launch() here so that the main server can finish 
      // its initialization even if Telegram's API is slow to respond.
      botInstance.launch().then(() => {
        logger.info('Telegram bot successfully connected in polling mode');
      }).catch((err) => {
        logger.error('Telegram polling failed to start after launch', { error: err.message });
      });

      logger.info('Telegram bot start command issued');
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

    // Telegraf's handleUpdate returns a promise
    await botInstance.handleUpdate(req.body, res);
    
    // Ensure we send a response to Telegram immediately
    if (!res.headersSent) {
      res.sendStatus(200);
    }
  } catch (error) {
    logger.error('Telegram webhook error', { error: error.message });
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
};

export const stopTelegramBot = async () => {
  if (botInstance) {
    try {
      await botInstance.stop();
      logger.info('Telegram bot stopped');
    } catch (err) {
      logger.error('Error during bot shutdown', { error: err.message });
    } finally {
      botInstance = null;
    }
  }
};

export default { initTelegramBot, getBot, handleWebhook, stopTelegramBot };
