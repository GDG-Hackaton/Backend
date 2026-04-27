import { Router } from 'express';
import SearchStrategyEngine from '../services/searchStrategyEngine.js';
import Case from '../modules/cases/Case.js';

const router = Router();

// Generate search strategy for a case
router.post('/generate/:caseId', async (req, res) => {
  try {
    const { caseId } = req.params;
    const options = req.body;
    
    const strategy = await SearchStrategyEngine.generateStrategy(caseId, options);
    
    // Save strategy to case
    await Case.findOneAndUpdate(
      { caseId },
      { 'searchStrategy': strategy }
    );
    
    res.json({
      success: true,
      data: strategy
    });
    
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Get strategy for a case
router.get('/:caseId', async (req, res) => {
  try {
    const { caseId } = req.params;
    
    const caseData = await Case.findOne({ caseId }).select('searchStrategy');
    
    if (!caseData) {
      return res.status(404).json({ success: false, error: 'Case not found' });
    }
    
    res.json({
      success: true,
      data: caseData.searchStrategy || null
    });
    
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Update zone search status
router.patch('/:caseId/zones/:zoneId', async (req, res) => {
  try {
    const { caseId, zoneId } = req.params;
    const { status, searchedBy, notes } = req.body;
    
    const caseData = await Case.findOne({ caseId });
    
    if (!caseData?.searchStrategy) {
      return res.status(404).json({ success: false, error: 'Strategy not found' });
    }
    
    const zone = caseData.searchStrategy.zones.find(z => z.id === zoneId);
    if (zone) {
      zone.searchStatus = status;
      zone.searchedBy = searchedBy;
      zone.searchedAt = new Date();
      zone.notes = notes;
    }
    
    await caseData.save();
    
    res.json({ success: true, data: zone });
    
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
