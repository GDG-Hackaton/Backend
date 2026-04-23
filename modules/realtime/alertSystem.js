export class AlertSystem {
  constructor(io) {
    this.io = io;
    this.alertLevels = {
      INFO: { color: "#3B82F6", priority: 1 },
      WARNING: { color: "#F59E0B", priority: 2 },
      URGENT: { color: "#EF4444", priority: 3 },
      CRITICAL: { color: "#7C3AED", priority: 4 },
    };

    this.alertQueue = [];
    this.processingInterval = null;
    this.startProcessing();
  }

  startProcessing() {
    this.processingInterval = setInterval(() => {
      this.processAlertQueue();
    }, 500);
  }

  async createAlert(type, data) {
    const alert = {
      id: this.generateAlertId(),
      type,
      data,
      ...data,
      timestamp: new Date(),
      status: "PENDING",
    };

    this.alertQueue.push(alert);

    if (this.alertLevels[data.level]?.priority >= 3) {
      await this.processAlert(alert);
    }

    return alert.id;
  }

  async processAlertQueue() {
    while (this.alertQueue.length > 0) {
      const alert = this.alertQueue.shift();
      await this.processAlert(alert);
    }
  }

  async processAlert(alert) {
    try {
      switch (alert.type) {
        case "NEW_HIGH_PRIORITY_CASE":
          await this.handleNewHighPriorityCase(alert);
          break;
        case "SIGHTING_CONFIRMED":
          await this.handleSightingConfirmed(alert);
          break;
        case "VOLUNTEER_NEEDED":
          await this.handleVolunteerNeeded(alert);
          break;
        case "CASE_RESOLVED":
          await this.handleCaseResolved(alert);
          break;
        case "DANGEROUS_AREA":
          await this.handleDangerousArea(alert);
          break;
        default:
          await this.handleGenericAlert(alert);
      }

      alert.status = "PROCESSED";
      alert.processedAt = new Date();
    } catch (error) {
      console.error("Alert processing failed:", error);
      alert.status = "FAILED";
      alert.error = error.message;
    }
  }

  async handleNewHighPriorityCase(alert) {
    const { caseId, caseData } = alert.data;

    const nearbyVolunteers = await this.findNearbyVolunteers(
      caseData.lastSeen.location.coordinates,
      10,
    );

    if (nearbyVolunteers.length > 0) {
      for (const volunteer of nearbyVolunteers) {
        this.io.to(volunteer.socketId).emit("urgent-alert", {
          type: "NEW_HIGH_PRIORITY_CASE",
          caseId,
          caseData: {
            summary: caseData.aiData?.summary,
            location: caseData.lastSeen.address,
            priority: caseData.priority.level,
          },
          action: "VIEW_CASE",
          expiresIn: 3600,
        });
      }
    }

    this.io.emit("community-alert", {
      type: "MISSING_PERSON",
      level: "HIGH",
      caseId,
      message: `URGENT: ${caseData.aiData?.summary || "Missing person reported in your area"}`,
      requiresAction: false,
    });
  }

  async handleSightingConfirmed(alert) {
    const { caseId, sighting } = alert.data;

    this.io.to(`case-${caseId}`).emit("sighting-alert", {
      caseId,
      sighting,
      message: `New sighting confirmed near ${sighting.location.address}`,
      timestamp: new Date(),
    });

    if (sighting.reportedBy) {
      const socketId = this.findUserSocket(sighting.reportedBy);
      if (socketId) {
        this.io.to(socketId).emit("personal-alert", {
          type: "SIGHTING_ON_YOUR_CASE",
          caseId,
          sighting,
          message:
            "Someone reported a possible sighting of your missing person",
        });
      }
    }
  }

  async handleVolunteerNeeded(alert) {
    const { caseId, zone, requiredCount } = alert.data;
    const availableVolunteers = await this.findAvailableVolunteers(
      zone.center,
      zone.radius,
    );

    for (const volunteer of availableVolunteers.slice(0, requiredCount * 2)) {
      this.io.to(volunteer.socketId).emit("volunteer-request", {
        type: "SEARCH_ASSISTANCE_NEEDED",
        caseId,
        zone,
        message: "Search assistance needed in your area",
        expiresIn: 1800,
      });
    }
  }

  async handleCaseResolved(alert) {
    const { caseId, outcome } = alert.data;

    this.io.to(`case-${caseId}`).emit("case-resolved", {
      caseId,
      outcome,
      message: `Case ${caseId} has been resolved: ${outcome}`,
      timestamp: new Date(),
    });

    this.io.emit("community-update", {
      type: "CASE_RESOLVED",
      message:
        "A missing person case has been resolved. Thank you to all volunteers!",
    });
  }

  async handleDangerousArea(alert) {
    const { location, warning } = alert.data;
    const nearbyUsers = await this.findNearbyUsers(location.coordinates, 2);

    for (const user of nearbyUsers) {
      this.io.to(user.socketId).emit("safety-alert", {
        type: "DANGEROUS_AREA",
        warning,
        location: location.address,
        message: `Warning: ${warning}. Exercise caution.`,
      });
    }
  }

  async handleGenericAlert(alert) {
    const { target, message, level } = alert;

    if (target === "all") {
      this.io.emit("alert", { message, level, timestamp: new Date() });
    } else if (target?.room) {
      this.io.to(target.room).emit("alert", {
        message,
        level,
        timestamp: new Date(),
      });
    } else if (target?.userId) {
      const socketId = this.findUserSocket(target.userId);
      if (socketId) {
        this.io.to(socketId).emit("alert", {
          message,
          level,
          timestamp: new Date(),
        });
      }
    }
  }

  async findNearbyVolunteers(coordinates, radiusKm) {
    const handler = global.socketHandler;
    if (handler?.findNearbyVolunteers) {
      return handler.findNearbyVolunteers(coordinates, radiusKm);
    }
    return this.findConnectedUsersByDistance(
      coordinates,
      radiusKm,
      (user) => user.volunteerStatus === "available",
    );
  }

  async findAvailableVolunteers(center, radiusKm) {
    const volunteers = await this.findNearbyVolunteers(center, radiusKm);
    return volunteers.filter((volunteer) => volunteer.status === "available");
  }

  async findNearbyUsers(coordinates, radiusKm) {
    return this.findConnectedUsersByDistance(coordinates, radiusKm, () => true);
  }

  async findConnectedUsersByDistance(coordinates, radiusKm, filterFn) {
    const users = [];
    const handler = global.socketHandler;
    const connected = handler?.connectedUsers || new Map();

    for (const [socketId, user] of connected.entries()) {
      if (
        !user.location ||
        !user.location.latitude ||
        !user.location.longitude
      ) {
        continue;
      }

      const distance = this.calculateDistance(
        user.location.latitude,
        user.location.longitude,
        coordinates[1],
        coordinates[0],
      );

      if (distance <= radiusKm && filterFn(user)) {
        users.push({ ...user, socketId, distance });
      }
    }

    return users.sort((a, b) => a.distance - b.distance);
  }

  findUserSocket(userId) {
    const handler = global.socketHandler;
    if (handler?.findUserSocket) {
      return handler.findUserSocket(userId);
    }

    const connected = handler?.connectedUsers || new Map();
    for (const [socketId, user] of connected.entries()) {
      if (user.userId === userId || user.deviceId === userId) {
        return socketId;
      }
    }
    return null;
  }

  calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  generateAlertId() {
    return `alert-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  stop() {
    if (this.processingInterval) {
      clearInterval(this.processingInterval);
      this.processingInterval = null;
    }
  }
}

export default new AlertSystem();
