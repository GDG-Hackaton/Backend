import { logger } from "../utils/logger.js";

class MetricsService {
  constructor() {
    this.metrics = {
      cases: {
        total: 0,
        resolved: 0,
        active: 0,
        byStatus: {},
        byPriority: {},
        averageResolutionTime: 0,
        successRate: 0,
      },
      users: {
        total: 0,
        active: 0,
        volunteers: 0,
        coordinators: 0,
        trustScoreAverage: 0,
      },
      communications: {
        messagesSent: 0,
        broadcastsSent: 0,
        platformsUsed: {},
        responseRate: 0,
      },
      ai: {
        extractionsPerformed: 0,
        summariesGenerated: 0,
        matchesFound: 0,
        accuracy: 0,
      },
      system: {
        uptime: 0,
        apiCalls: 0,
        errors: 0,
        performance: {},
      },
    };

    this.startTime = Date.now();
    this.isInitialized = false;
  }

  /**
   * Initialize the metrics service
   */
  async initialize() {
    if (this.isInitialized) return;

    try {
      // Load initial metrics from database if available
      await this.loadInitialMetrics();

      // Start periodic metrics updates
      this.startMetricsCollection();

      this.isInitialized = true;
      logger.info("Metrics service initialized");
    } catch (error) {
      logger.error("Failed to initialize metrics service:", error);
    }
  }

  /**
   * Load initial metrics from database
   */
  async loadInitialMetrics() {
    try {
      // This would load metrics from database in production
      // For now, we'll start with zeros
      logger.info("Loading initial metrics...");
    } catch (error) {
      logger.warn("Could not load initial metrics:", error.message);
    }
  }

  /**
   * Start periodic metrics collection
   */
  startMetricsCollection() {
    // Update metrics every 5 minutes
    setInterval(
      () => {
        this.updateSystemMetrics();
      },
      5 * 60 * 1000,
    );

    // Update success rates every hour
    setInterval(
      () => {
        this.calculateSuccessRates();
      },
      60 * 60 * 1000,
    );
  }

  /**
   * Record a case creation
   */
  recordCaseCreated(priority = "medium") {
    this.metrics.cases.total++;
    this.metrics.cases.active++;
    this.metrics.cases.byPriority[priority] =
      (this.metrics.cases.byPriority[priority] || 0) + 1;
    this.metrics.cases.byStatus["active"] =
      (this.metrics.cases.byStatus["active"] || 0) + 1;
  }

  /**
   * Record a case resolution
   */
  recordCaseResolved(resolutionTime = null) {
    this.metrics.cases.resolved++;
    this.metrics.cases.active = Math.max(0, this.metrics.cases.active - 1);
    this.metrics.cases.byStatus["active"] = Math.max(
      0,
      (this.metrics.cases.byStatus["active"] || 0) - 1,
    );
    this.metrics.cases.byStatus["resolved"] =
      (this.metrics.cases.byStatus["resolved"] || 0) + 1;

    if (resolutionTime) {
      this.updateAverageResolutionTime(resolutionTime);
    }
  }

  /**
   * Record user registration
   */
  recordUserRegistered(role = "volunteer") {
    this.metrics.users.total++;
    this.metrics.users[role + "s"] = (this.metrics.users[role + "s"] || 0) + 1;
  }

  /**
   * Record message sent
   */
  recordMessageSent(platform) {
    this.metrics.communications.messagesSent++;
    this.metrics.communications.platformsUsed[platform] =
      (this.metrics.communications.platformsUsed[platform] || 0) + 1;
  }

  /**
   * Record broadcast sent
   */
  recordBroadcastSent(platforms = []) {
    this.metrics.communications.broadcastsSent++;
    platforms.forEach((platform) => {
      this.recordMessageSent(platform);
    });
  }

  /**
   * Record AI extraction
   */
  recordAIExtraction(success = true) {
    this.metrics.ai.extractionsPerformed++;
    if (success) {
      this.metrics.ai.accuracy =
        (this.metrics.ai.accuracy * (this.metrics.ai.extractionsPerformed - 1) +
          1) /
        this.metrics.ai.extractionsPerformed;
    }
  }

  /**
   * Record AI summary generation
   */
  recordAISummary() {
    this.metrics.ai.summariesGenerated++;
  }

  /**
   * Record successful match
   */
  recordMatchFound() {
    this.metrics.ai.matchesFound++;
  }

  /**
   * Record API call
   */
  recordAPICall() {
    this.metrics.system.apiCalls++;
  }


  recordError() {
    this.metrics.system.errors++;
  }


  updateAverageResolutionTime(newTime) {
    const currentTotal =
      this.metrics.cases.averageResolutionTime *
      (this.metrics.cases.resolved - 1);
    this.metrics.cases.averageResolutionTime =
      (currentTotal + newTime) / this.metrics.cases.resolved;
  }

  /**
   * Calculate success rates
   */
  calculateSuccessRates() {
    if (this.metrics.cases.total > 0) {
      this.metrics.cases.successRate =
        (this.metrics.cases.resolved / this.metrics.cases.total) * 100;
    }

    if (this.metrics.communications.messagesSent > 0) {
      // This would need actual response tracking in production
      this.metrics.communications.responseRate = 75; // Placeholder
    }
  }

  /**
   * Update system metrics
   */
  updateSystemMetrics() {
    this.metrics.system.uptime = Date.now() - this.startTime;

    // Calculate performance metrics
    const uptimeHours = this.metrics.system.uptime / (1000 * 60 * 60);
    this.metrics.system.performance = {
      apiCallsPerHour: this.metrics.system.apiCalls / Math.max(uptimeHours, 1),
      errorsPerHour: this.metrics.system.errors / Math.max(uptimeHours, 1),
      casesPerHour: this.metrics.cases.total / Math.max(uptimeHours, 1),
    };
  }

  /**
   * Get all metrics
   */
  getMetrics() {
    this.updateSystemMetrics();
    this.calculateSuccessRates();

    return {
      ...this.metrics,
      timestamp: new Date(),
      version: "1.0.0",
    };
  }

  /**
   * Get specific metric category
   */
  getMetricsByCategory(category) {
    if (this.metrics[category]) {
      return {
        [category]: this.metrics[category],
        timestamp: new Date(),
      };
    }
    return null;
  }

  /**
   * Reset metrics (for testing)
   */
  resetMetrics() {
    Object.keys(this.metrics).forEach((category) => {
      if (typeof this.metrics[category] === "object") {
        Object.keys(this.metrics[category]).forEach((key) => {
          if (typeof this.metrics[category][key] === "number") {
            this.metrics[category][key] = 0;
          } else if (typeof this.metrics[category][key] === "object") {
            this.metrics[category][key] = {};
          }
        });
      }
    });
    this.startTime = Date.now();
    logger.info("Metrics reset");
  }

  /**
   * Export metrics for backup/reporting
   */
  exportMetrics() {
    return {
      metrics: this.getMetrics(),
      exportTime: new Date(),
      format: "json",
    };
  }
}

// Export singleton instance
export const metricsService = new MetricsService();
