import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { requireAdmin } from '../middleware/rbacMiddleware.js';
import SocialScraperService from '../services/socialScraper.js';

const router = Router();

// Manual trigger - scrape all sources
router.post('/all', authenticate, requireAdmin, async (req, res) => {
  try {
    const cases = await SocialScraperService.scrapeAllSources();
    
    res.json({
      success: true,
      data: {
        casesCreated: cases.length,
        cases: cases.map(c => ({
          caseId: c?.caseId,
          source: c?.source?.type,
          confidence: c?.aiData?.confidenceScore
        }))
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Scrape specific URL
router.post('/url', authenticate, requireAdmin, async (req, res) => {
  try {
    const { url } = req.body;
    
    if (!url) {
      return res.status(400).json({ success: false, error: 'URL required' });
    }
    
    const caseData = await SocialScraperService.scrapeUrl(url);
    
    res.json({
      success: true,
      data: caseData
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Get scraper status
router.get('/status', authenticate, requireAdmin, (req, res) => {
  res.json({
    success: true,
    data: SocialScraperService.getStats()
  });
});

router.get('/sources', authenticate, requireAdmin, (req, res) => {
  res.json({
    success: true,
    data: SocialScraperService.getSources(),
  });
});

router.put('/sources', authenticate, requireAdmin, (req, res) => {
  const updated = SocialScraperService.updateSources(req.body || {});
  res.json({
    success: true,
    data: updated,
  });
});

router.post('/scheduler/start', authenticate, requireAdmin, (req, res) => {
  SocialScraperService.startScheduler();
  res.json({
    success: true,
    data: SocialScraperService.getStats(),
  });
});

router.post('/scheduler/stop', authenticate, requireAdmin, (req, res) => {
  SocialScraperService.stopScheduler();
  res.json({
    success: true,
    data: SocialScraperService.getStats(),
  });
});

export default router;
