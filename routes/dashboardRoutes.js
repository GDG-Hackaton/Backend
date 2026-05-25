import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { requireAdmin } from '../middleware/rbacMiddleware.js';
import Case from '../modules/cases/Case.js';
import User from '../modules/users/User.js';
import TelegramInteraction from '../models/TelegramInteraction.js';
import webChannelAutomationService from '../services/webChannelAutomation.js';

const router = Router();

router.use(authenticate, requireAdmin);

router.get('/stats', async (req, res) => {
  try {
    const now = new Date();
    const twentyFourHoursAgo = new Date(now - 24 * 60 * 60 * 1000);
    const sevenDaysAgo = new Date(now - 7 * 24 * 60 * 60 * 1000);
    
    // Active cases
    const activeCases = await Case.countDocuments({ status: 'active' });
    const previousActiveCases = await Case.countDocuments({
      status: 'active',
      createdAt: { $lte: twentyFourHoursAgo }
    });
    
    // Resolved cases
    const resolvedCases = await Case.countDocuments({ status: 'resolved' });
    const totalCases = await Case.countDocuments({});
    
    // Success rate
    const successRate = totalCases > 0 ? Math.round((resolvedCases / totalCases) * 100) : 0;
    
    // Online volunteers
    const onlineVolunteers = await User.countDocuments({
      'volunteerStatus.isAvailable': true,
      lastSeen: { $gte: new Date(now - 15 * 60 * 1000) }
    });
    
    // Priority distribution
    const priorityDistribution = await Case.aggregate([
      { $match: { status: 'active' } },
      { $group: { _id: '$priority.level', value: { $sum: 1 } } },
      { $project: { name: '$_id', value: 1, _id: 0 } }
    ]);
    
    // Volunteer hours
    const volunteerStats = await User.aggregate([
      { $group: { _id: null, totalHours: { $sum: '$trustScore.volunteerHours' } } }
    ]);
    const telegramHealth = await TelegramInteraction.aggregate([
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          pending: {
            $sum: { $cond: [{ $eq: ["$caseCreationStatus", "pending_confirmation"] }, 1, 0] },
          },
          created: {
            $sum: { $cond: [{ $eq: ["$caseCreationStatus", "created"] }, 1, 0] },
          },
          failed: {
            $sum: { $cond: [{ $eq: ["$caseCreationStatus", "failed"] }, 1, 0] },
          },
          cancelled: {
            $sum: { $cond: [{ $eq: ["$caseCreationStatus", "cancelled"] }, 1, 0] },
          },
        },
      },
    ]);
    
    // Calculate changes
    const activeCasesChange = previousActiveCases > 0 
      ? Math.round(((activeCases - previousActiveCases) / previousActiveCases) * 100)
      : 0;
    
    res.json({
      success: true,
      data: {
        activeCases,
        activeCasesChange,
        onlineVolunteers,
        volunteersChange: 15,
        successRate,
        successRateChange: 5,
        avgResponseTime: 12,
        responseTimeChange: -8,
        totalSearches: 1247,
        volunteerHours: volunteerStats[0]?.totalHours || 0,
        aiConfidence: 78,
        coverageArea: 156,
        priorityDistribution,
        telegramIntake: telegramHealth[0] || {
          total: 0,
          pending: 0,
          created: 0,
          failed: 0,
          cancelled: 0,
        },
      }
    });
    
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Get analytics data
router.get('/analytics', async (req, res) => {
  try {
    const { range = '24h' } = req.query;
    
    const hours = range === '24h' ? 24 : range === '7d' ? 168 : 720;
    const interval = range === '24h' ? 2 : range === '7d' ? 6 : 24;
    
    const now = new Date();
    const startTime = new Date(now - hours * 60 * 60 * 1000);
    const bucketMs = interval * 60 * 60 * 1000;

    const [reportedBuckets, resolvedBuckets] = await Promise.all([
      Case.aggregate([
        { $match: { createdAt: { $gte: startTime, $lte: now } } },
        {
          $project: {
            bucket: {
              $floor: {
                $divide: [{ $subtract: ['$createdAt', startTime] }, bucketMs]
              }
            }
          }
        },
        { $group: { _id: '$bucket', count: { $sum: 1 } } }
      ]),
      Case.aggregate([
        {
          $match: {
            status: 'resolved',
            'resolution.resolvedAt': { $gte: startTime, $lte: now }
          }
        },
        {
          $project: {
            bucket: {
              $floor: {
                $divide: [{ $subtract: ['$resolution.resolvedAt', startTime] }, bucketMs]
              }
            }
          }
        },
        { $group: { _id: '$bucket', count: { $sum: 1 } } }
      ])
    ]);

    const reportedMap = new Map(reportedBuckets.map((item) => [item._id, item.count]));
    const resolvedMap = new Map(resolvedBuckets.map((item) => [item._id, item.count]));
    const totalBuckets = Math.ceil(hours / interval);

    const trend = Array.from({ length: totalBuckets }, (_, index) => {
      const timeStart = new Date(startTime.getTime() + index * bucketMs);
      return {
        time: timeStart.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
        reported: reportedMap.get(index) || 0,
        resolved: resolvedMap.get(index) || 0
      };
    });
    
    // Recent activities
    const recentCases = await Case.find()
      .sort({ createdAt: -1 })
      .limit(10)
      .select('caseId person createdAt status');
    
    const activities = recentCases.map(c => ({
      id: c._id,
      type: c.status === 'active' ? 'case_created' : 'resolved',
      title: c.status === 'active' ? 'New case reported' : 'Case resolved',
      description: `${c.person?.name || 'Unknown'} ${c.status === 'active' ? 'reported missing' : 'found safe'}`,
      time: new Date(c.createdAt).toLocaleTimeString()
    }));
    
    const telegramFailures = await TelegramInteraction.find({
      caseCreationStatus: "failed",
    })
      .sort({ createdAt: -1 })
      .limit(8)
      .select("failureReason aiConfidence detectedLanguage createdAt interactionType");

    res.json({
      success: true,
      data: {
        trend,
        activities,
        telegramFailures,
      }
    });
    
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/telegram/retry/:interactionId', async (req, res) => {
  try {
    const { interactionId } = req.params;
    const actorId = req.user?.id || req.user?.userId || "admin";
    const result = await webChannelAutomationService.retryFailedInteraction(
      interactionId,
      actorId,
    );
    return res.json({
      success: true,
      data: {
        status: result.status,
        caseId: result.caseData?.caseId || result.interaction?.caseId || null,
      },
    });
  } catch (error) {
    return res
      .status(error.statusCode || 500)
      .json({ success: false, error: error.message });
  }
});

export default router;
