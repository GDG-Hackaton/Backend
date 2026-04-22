import cron from 'node-cron';
import channelService from '../services/channelService.js';
import logger from '../../../utils/logger.js';

export const startDailySummaryCron = () => {
  const task = cron.schedule('0 9 * * *', async () => {
    logger.info('Running daily channel summary');
    await channelService.broadcastDailySummary();
  });

  logger.info('Daily summary cron scheduled for 9:00 AM');
  return task;
};
