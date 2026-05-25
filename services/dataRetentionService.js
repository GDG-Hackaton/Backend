import cron from "node-cron";
import Case from "../modules/cases/Case.js";
import User from "../modules/users/User.js";
import { logger } from "../utils/logger.js";

class DataRetentionService {
  constructor() {
    this.retentionPeriod = {
      cases: 90, // days
      userActivity: 365, // days
      logs: 30, // days
    };

    this.isRunning = false;
  }

  /**
   * Start the data retention scheduler
   */
  startScheduler() {
    if (this.isRunning) {
      logger.warn("Data retention scheduler already running");
      return;
    }

    logger.info("Starting data retention scheduler...");

    // Run daily at 2 AM
    cron.schedule("0 2 * * *", async () => {
      try {
        await this.performDataCleanup();
      } catch (error) {
        logger.error("Data retention cleanup failed:", error);
      }
    });

    // Also run cleanup on startup (after a delay)
    setTimeout(async () => {
      try {
        await this.performDataCleanup();
        logger.info("Initial data cleanup completed");
      } catch (error) {
        logger.error("Initial data cleanup failed:", error);
      }
    }, 30000); // 30 seconds after startup

    this.isRunning = true;
    logger.info("Data retention scheduler started");
  }

  /**
   * Perform comprehensive data cleanup
   */
  async performDataCleanup() {
    const startTime = Date.now();
    logger.info("Starting scheduled data cleanup...");

    const results = {
      casesArchived: 0,
      casesLegacy: 0,
      casesAnonymized: 0,
      userActivityCleaned: 0,
      logsCleaned: 0,
      errors: [],
    };

    try {
      // Clean up old resolved cases
      const caseLifecycle = await this.cleanupOldCases();
      results.casesArchived = caseLifecycle.archived;
      results.casesLegacy = caseLifecycle.legacy;
      results.casesAnonymized = caseLifecycle.anonymized;

      // Clean up old user activity logs
      results.userActivityCleaned = await this.cleanupUserActivity();

      // Clean up old system logs
      results.logsCleaned = await this.cleanupSystemLogs();

      const duration = Date.now() - startTime;
      logger.info(`Data cleanup completed in ${duration}ms`, {
        casesArchived: results.casesArchived,
        casesLegacy: results.casesLegacy,
        casesAnonymized: results.casesAnonymized,
        userActivityCleaned: results.userActivityCleaned,
        logsCleaned: results.logsCleaned,
      });
    } catch (error) {
      logger.error("Data cleanup failed:", error);
      results.errors.push(error.message);
    }

    return results;
  }

  /**
   * Archive and anonymize cases based on lifecycle policy
   */
  async cleanupOldCases() {
    const privacyShieldCutoff = new Date(Date.now() - 48 * 60 * 60 * 1000);
    const archivedCutoff = new Date();
    archivedCutoff.setDate(archivedCutoff.getDate() - this.retentionPeriod.cases);

    const legacyCutoff = new Date();
    legacyCutoff.setFullYear(legacyCutoff.getFullYear() - 1);

    const privacyShieldResult = await Case.updateMany(
      {
        "resolution.outcome": "found_safe",
        "resolution.resolvedAt": { $lt: privacyShieldCutoff },
        "privacyShield.isRedacted": { $ne: true },
      },
      {
        $set: {
          "person.name": "Identity protected",
          "person.description": "Case resolved. Personal details have been redacted for privacy.",
          "person.imageUrl": null,
          "person.imageData": null,
          "person.embedding": [],
          "person.distinguishingFeatures": [],
          "notifications.smsPhone": null,
          "notifications.emailTo": null,
          "privacyShield.isRedacted": true,
          "privacyShield.appliedAt": new Date(),
          "privacyShield.reason": "Automatic privacy shield after 48 hours",
        },
      },
    );

    const archiveResult = await Case.updateMany(
      {
        status: "resolved",
        updatedAt: { $lt: archivedCutoff },
      },
      {
        $set: {
          status: "archived",
          "person.name": "Archived Record",
          "person.imageUrl": null,
          "notifications.smsPhone": null,
          "reportedBy.deviceId": "anonymized",
        },
      },
    );

    const legacyResult = await Case.updateMany(
      {
        status: "archived",
        updatedAt: { $lt: legacyCutoff },
      },
      {
        $set: {
          status: "legacy",
        },
      },
    );

    const anonymizedCount = archiveResult.modifiedCount;

    if (archiveResult.modifiedCount > 0 || legacyResult.modifiedCount > 0) {
      logger.info("Case lifecycle retention applied", {
        privacyShielded: privacyShieldResult.modifiedCount,
        archived: archiveResult.modifiedCount,
        legacy: legacyResult.modifiedCount,
      });
    }

    return {
      archived: archiveResult.modifiedCount,
      legacy: legacyResult.modifiedCount,
      anonymized: anonymizedCount + privacyShieldResult.modifiedCount,
    };
  }

  /**
   * Clean up old user activity logs
   */
  async cleanupUserActivity() {
    const cutoffDate = new Date();
    cutoffDate.setDate(
      cutoffDate.getDate() - this.retentionPeriod.userActivity,
    );

    // Remove old activity logs from users
    const result = await User.updateMany(
      {},
      {
        $pull: {
          activityLog: {
            timestamp: { $lt: cutoffDate },
          },
        },
      },
    );

    if (result.modifiedCount > 0) {
      logger.info(`Cleaned activity logs for ${result.modifiedCount} users`);
    }

    return result.modifiedCount;
  }

  /**
   * Clean up old system logs (if using a logging database)
   */
  async cleanupSystemLogs() {
    // This would depend on your logging storage solution
    // For now, just return 0 as we're using console/file logging
    return 0;
  }

  /**
   * Manually trigger data cleanup (for admin use)
   */
  async manualCleanup() {
    logger.info("Manual data cleanup triggered by admin");
    return await this.performDataCleanup();
  }

  /**
   * Get retention policy information
   */
  getRetentionPolicy() {
    return {
      cases: `${this.retentionPeriod.cases} days`,
      userActivity: `${this.retentionPeriod.userActivity} days`,
      logs: `${this.retentionPeriod.logs} days`,
      lastCleanup: null, // Would need to track this in database
      nextCleanup: this.getNextCleanupTime(),
    };
  }

  /**
   * Get next scheduled cleanup time
   */
  getNextCleanupTime() {
    const now = new Date();
    const nextCleanup = new Date(now);
    nextCleanup.setHours(2, 0, 0, 0); // 2 AM tomorrow

    if (nextCleanup <= now) {
      nextCleanup.setDate(nextCleanup.getDate() + 1);
    }

    return nextCleanup;
  }

  /**
   * Update retention periods (admin function)
   */
  updateRetentionPolicy(newPolicy) {
    if (newPolicy.cases && typeof newPolicy.cases === "number") {
      this.retentionPeriod.cases = Math.max(30, newPolicy.cases); // Minimum 30 days
    }
    if (newPolicy.userActivity && typeof newPolicy.userActivity === "number") {
      this.retentionPeriod.userActivity = Math.max(90, newPolicy.userActivity);
    }
    if (newPolicy.logs && typeof newPolicy.logs === "number") {
      this.retentionPeriod.logs = Math.max(7, newPolicy.logs);
    }

    logger.info("Data retention policy updated:", this.retentionPeriod);
    return this.retentionPeriod;
  }
}

// Export singleton instance
const dataRetentionService = new DataRetentionService();
export default dataRetentionService;
