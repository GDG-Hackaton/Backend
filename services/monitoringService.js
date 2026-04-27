import { logger } from "../utils/logger.js";

class MonitoringService {
  constructor() {
    this.metrics = {
      responseTimes: [],
      errorRates: [],
      throughput: [],
      memoryUsage: [],
      cpuUsage: [],
      activeConnections: [],
      databaseConnections: [],
    };

    this.alerts = [];
    this.thresholds = {
      responseTime: 5000, // 5 seconds
      errorRate: 0.05, // 5%
      memoryUsage: 0.95, // 95%
      cpuUsage: 0.9, // 90%
      activeConnections: 1000,
    };

    this.isInitialized = false;
    this.monitoringInterval = null;
  }

  /**
   * Initialize the monitoring service
   */
  async initialize() {
    if (this.isInitialized) return;

    try {
      this.startMonitoring();
      this.isInitialized = true;
      logger.info("Monitoring service initialized");
    } catch (error) {
      logger.error("Failed to initialize monitoring service:", error);
      throw error;
    }
  }

  /**
   * Start monitoring data collection
   */
  startMonitoring() {
    // Collect metrics every 30 seconds
    this.monitoringInterval = setInterval(() => {
      this.collectSystemMetrics();
      this.checkThresholds();
    }, 30000);

    // Clean up old metrics every hour
    setInterval(
      () => {
        this.cleanupOldMetrics();
      },
      60 * 60 * 1000,
    );

    logger.info("Monitoring data collection started");
  }

  /**
   * Stop monitoring
   */
  stopMonitoring() {
    if (this.monitoringInterval) {
      clearInterval(this.monitoringInterval);
      this.monitoringInterval = null;
      logger.info("Monitoring stopped");
    }
  }

  /**
   * Record API response time
   */
  recordResponseTime(endpoint, method, responseTime, statusCode) {
    const metric = {
      timestamp: new Date(),
      endpoint,
      method,
      responseTime,
      statusCode,
      isError: statusCode >= 400,
    };

    this.metrics.responseTimes.push(metric);

    // Keep only last 1000 response times
    if (this.metrics.responseTimes.length > 1000) {
      this.metrics.responseTimes = this.metrics.responseTimes.slice(-1000);
    }
  }

  /**
   * Record error
   */
  recordError(endpoint, method, error, statusCode = 500) {
    const metric = {
      timestamp: new Date(),
      endpoint,
      method,
      error: error.message || error,
      statusCode,
    };

    this.metrics.errorRates.push(metric);

    // Keep only last 500 errors
    if (this.metrics.errorRates.length > 500) {
      this.metrics.errorRates = this.metrics.errorRates.slice(-500);
    }
  }

  /**
   * Record throughput
   */
  recordThroughput(requestsPerMinute) {
    const metric = {
      timestamp: new Date(),
      requestsPerMinute,
    };

    this.metrics.throughput.push(metric);

    // Keep only last 100 throughput measurements
    if (this.metrics.throughput.length > 100) {
      this.metrics.throughput = this.metrics.throughput.slice(-100);
    }
  }

  /**
   * Collect system metrics
   */
  collectSystemMetrics() {
    try {
      const memUsage = process.memoryUsage();
      const cpuUsage = process.cpuUsage();

      const memoryMetric = {
        timestamp: new Date(),
        rss: memUsage.rss,
        heapTotal: memUsage.heapTotal,
        heapUsed: memUsage.heapUsed,
        external: memUsage.external,
        percentage: memUsage.heapUsed / memUsage.heapTotal,
      };

      const cpuMetric = {
        timestamp: new Date(),
        user: cpuUsage.user,
        system: cpuUsage.system,
      };

      this.metrics.memoryUsage.push(memoryMetric);
      this.metrics.cpuUsage.push(cpuMetric);

      // Keep only last 100 system metrics
      if (this.metrics.memoryUsage.length > 100) {
        this.metrics.memoryUsage = this.metrics.memoryUsage.slice(-100);
      }
      if (this.metrics.cpuUsage.length > 100) {
        this.metrics.cpuUsage = this.metrics.cpuUsage.slice(-100);
      }

      // Force garbage collection if memory usage is very high
      if (memoryMetric.percentage > 0.9 && global.gc) {
        global.gc();
      }
    } catch (error) {
      logger.error("Failed to collect system metrics:", error);
    }
  }

  /**
   * Record active connections
   */
  recordActiveConnections(count) {
    const metric = {
      timestamp: new Date(),
      count,
    };

    this.metrics.activeConnections.push(metric);

    // Keep only last 100 connection metrics
    if (this.metrics.activeConnections.length > 100) {
      this.metrics.activeConnections =
        this.metrics.activeConnections.slice(-100);
    }
  }

  /**
   * Record database connections
   */
  recordDatabaseConnections(count) {
    const metric = {
      timestamp: new Date(),
      count,
    };

    this.metrics.databaseConnections.push(metric);

    // Keep only last 100 database metrics
    if (this.metrics.databaseConnections.length > 100) {
      this.metrics.databaseConnections =
        this.metrics.databaseConnections.slice(-100);
    }
  }

  /**
   * Check thresholds and create alerts
   */
  checkThresholds() {
    const now = new Date();

    // Check response time threshold
    const recentResponses = this.metrics.responseTimes.filter(
      (m) => now - m.timestamp < 5 * 60 * 1000, // Last 5 minutes
    );

    if (recentResponses.length > 0) {
      const avgResponseTime =
        recentResponses.reduce((sum, m) => sum + m.responseTime, 0) /
        recentResponses.length;

      if (avgResponseTime > this.thresholds.responseTime) {
        this.createAlert(
          "High response time",
          `Average response time: ${avgResponseTime.toFixed(2)}ms`,
          "warning",
        );
      }
    }

    // Check error rate threshold
    const recentErrors = this.metrics.errorRates.filter(
      (m) => now - m.timestamp < 5 * 60 * 1000, // Last 5 minutes
    );

    const recentRequests = recentResponses.length;
    if (recentRequests > 0) {
      const errorRate = recentErrors.length / recentRequests;

      if (errorRate > this.thresholds.errorRate) {
        this.createAlert(
          "High error rate",
          `Error rate: ${(errorRate * 100).toFixed(2)}%`,
          "error",
        );
      }
    }

    // Check memory usage threshold
    const latestMemory =
      this.metrics.memoryUsage[this.metrics.memoryUsage.length - 1];
    if (latestMemory && latestMemory.percentage > this.thresholds.memoryUsage) {
      this.createAlert(
        "High memory usage",
        `Memory usage: ${(latestMemory.percentage * 100).toFixed(2)}%`,
        "warning",
      );
    }

    // Check active connections threshold
    const latestConnections =
      this.metrics.activeConnections[this.metrics.activeConnections.length - 1];
    if (
      latestConnections &&
      latestConnections.count > this.thresholds.activeConnections
    ) {
      this.createAlert(
        "High connection count",
        `Active connections: ${latestConnections.count}`,
        "warning",
      );
    }
  }

  /**
   * Create an alert
   */
  createAlert(title, message, severity = "info") {
    const alert = {
      id: this.generateAlertId(),
      timestamp: new Date(),
      title,
      message,
      severity,
      acknowledged: false,
      resolved: false,
    };

    this.alerts.push(alert);

    // Keep only last 100 alerts
    if (this.alerts.length > 100) {
      this.alerts = this.alerts.slice(-100);
    }

    logger.warn(`Monitoring alert: ${title} - ${message}`);

    if (global.alertSystem?.createAlert) {
      global.alertSystem.createAlert("MONITORING_EVENT", {
        target: "all",
        message: `${title}: ${message}`,
        level: severity,
      });
    }

    return alert;
  }

  /**
   * Generate unique alert ID
   */
  generateAlertId() {
    return `alert_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Acknowledge alert
   */
  acknowledgeAlert(alertId) {
    const alert = this.alerts.find((a) => a.id === alertId);
    if (alert) {
      alert.acknowledged = true;
      alert.acknowledgedAt = new Date();
      return true;
    }
    return false;
  }

  /**
   * Resolve alert
   */
  resolveAlert(alertId) {
    const alert = this.alerts.find((a) => a.id === alertId);
    if (alert) {
      alert.resolved = true;
      alert.resolvedAt = new Date();
      return true;
    }
    return false;
  }

  /**
   * Get monitoring dashboard data
   */
  getDashboardData() {
    const now = new Date();
    const lastHour = new Date(now.getTime() - 60 * 60 * 1000);
    const last24Hours = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    return {
      summary: this.getSummaryMetrics(),
      charts: {
        responseTimes: this.getResponseTimeChart(lastHour),
        errorRates: this.getErrorRateChart(lastHour),
        throughput: this.getThroughputChart(lastHour),
        systemResources: this.getSystemResourcesChart(lastHour),
      },
      alerts: this.getActiveAlerts(),
      health: this.getHealthStatus(),
    };
  }

  /**
   * Get summary metrics
   */
  getSummaryMetrics() {
    const now = new Date();
    const lastHour = new Date(now.getTime() - 60 * 60 * 1000);

    const recentResponses = this.metrics.responseTimes.filter(
      (m) => m.timestamp >= lastHour,
    );
    const recentErrors = this.metrics.errorRates.filter(
      (m) => m.timestamp >= lastHour,
    );

    const avgResponseTime =
      recentResponses.length > 0
        ? recentResponses.reduce((sum, m) => sum + m.responseTime, 0) /
          recentResponses.length
        : 0;

    const errorRate =
      recentResponses.length > 0
        ? (recentErrors.length / recentResponses.length) * 100
        : 0;

    const latestMemory =
      this.metrics.memoryUsage[this.metrics.memoryUsage.length - 1];
    const latestConnections =
      this.metrics.activeConnections[this.metrics.activeConnections.length - 1];

    return {
      avgResponseTime: Math.round(avgResponseTime),
      errorRate: Math.round(errorRate * 100) / 100,
      memoryUsage: latestMemory ? Math.round(latestMemory.percentage * 100) : 0,
      activeConnections: latestConnections ? latestConnections.count : 0,
      totalRequests: recentResponses.length,
      totalErrors: recentErrors.length,
    };
  }

  /**
   * Get response time chart data
   */
  getResponseTimeChart(since) {
    return this.metrics.responseTimes
      .filter((m) => m.timestamp >= since)
      .map((m) => ({
        timestamp: m.timestamp,
        value: m.responseTime,
        endpoint: m.endpoint,
      }));
  }

  /**
   * Get error rate chart data
   */
  getErrorRateChart(since) {
    const timeBuckets = {};
    const interval = 5 * 60 * 1000; // 5 minutes

    this.metrics.responseTimes
      .filter((m) => m.timestamp >= since)
      .forEach((m) => {
        const bucket = Math.floor(m.timestamp.getTime() / interval) * interval;
        if (!timeBuckets[bucket]) {
          timeBuckets[bucket] = { total: 0, errors: 0 };
        }
        timeBuckets[bucket].total++;
        if (m.isError) timeBuckets[bucket].errors++;
      });

    return Object.entries(timeBuckets).map(([timestamp, data]) => ({
      timestamp: new Date(parseInt(timestamp)),
      errorRate: data.total > 0 ? (data.errors / data.total) * 100 : 0,
    }));
  }

  /**
   * Get throughput chart data
   */
  getThroughputChart(since) {
    return this.metrics.throughput
      .filter((m) => m.timestamp >= since)
      .map((m) => ({
        timestamp: m.timestamp,
        requestsPerMinute: m.requestsPerMinute,
      }));
  }

  /**
   * Get system resources chart data
   */
  getSystemResourcesChart(since) {
    const memoryData = this.metrics.memoryUsage
      .filter((m) => m.timestamp >= since)
      .map((m) => ({
        timestamp: m.timestamp,
        memoryUsage: m.percentage * 100,
      }));

    const cpuData = this.metrics.cpuUsage
      .filter((m) => m.timestamp >= since)
      .map((m) => ({
        timestamp: m.timestamp,
        cpuUsage: (m.user + m.system) / 1000, // Convert to seconds
      }));

    return {
      memory: memoryData,
      cpu: cpuData,
    };
  }

  /**
   * Get active alerts
   */
  getActiveAlerts() {
    return this.alerts
      .filter((a) => !a.resolved)
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 10);
  }

  /**
   * Get health status
   */
  getHealthStatus() {
    const summary = this.getSummaryMetrics();

    let status = "healthy";
    let issues = [];

    if (summary.avgResponseTime > this.thresholds.responseTime) {
      status = "degraded";
      issues.push("High response times");
    }

    if (summary.errorRate > this.thresholds.errorRate * 100) {
      status = "unhealthy";
      issues.push("High error rate");
    }

    if (summary.memoryUsage > this.thresholds.memoryUsage * 100) {
      status = "degraded";
      issues.push("High memory usage");
    }

    return {
      status,
      issues,
      lastChecked: new Date(),
    };
  }

  /**
   * Clean up old metrics
   */
  cleanupOldMetrics() {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000); // 24 hours ago

    Object.keys(this.metrics).forEach((key) => {
      this.metrics[key] = this.metrics[key].filter(
        (m) => m.timestamp >= cutoff,
      );
    });

    logger.info("Old monitoring metrics cleaned up");
  }

  /**
   * Update thresholds
   */
  updateThresholds(newThresholds) {
    Object.assign(this.thresholds, newThresholds);
    logger.info("Monitoring thresholds updated:", this.thresholds);
  }

  /**
   * Get monitoring service stats
   */
  getStats() {
    return {
      initialized: this.isInitialized,
      monitoringActive: !!this.monitoringInterval,
      metricsCollected: Object.keys(this.metrics).reduce(
        (total, key) => total + this.metrics[key].length,
        0,
      ),
      activeAlerts: this.alerts.filter((a) => !a.resolved).length,
      thresholds: this.thresholds,
      lastUpdated: new Date(),
    };
  }
}

// Export singleton instance
export const monitoringService = new MonitoringService();
