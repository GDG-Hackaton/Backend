import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { requireAdmin } from '../middleware/rbacMiddleware.js';
import SocialScraperService from '../services/socialScraper.js';

const router = Router();

router.use(authenticate, requireAdmin);

// Manual trigger - scrape all sources
router.post('/scrape/all', async (req, res) => {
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
router.post('/scrape/url', async (req, res) => {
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
router.get('/scrape/status', (req, res) => {
  res.json({
    success: true,
    data: SocialScraperService.getStats()
  });
});

export default router;
