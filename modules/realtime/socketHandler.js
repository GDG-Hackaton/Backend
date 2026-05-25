import Case from '../cases/Case.js';
import User from '../users/User.js';


export class SocketHandler {
  constructor(io) {
    if (!io) {
      throw new Error("SocketHandler requires 'io' instance");
    }
    this.io = io;
    this.connectedUsers = new Map();
    this.caseRooms = new Map();
    this.setupHandlers();
  }

  setupHandlers() {
    this.io.on('connection', (socket) => {
      console.log(`🔌 Socket connected: ${socket.id}`);
      
      this.handleConnection(socket);
      this.handleDisconnection(socket);
      this.handleCaseEvents(socket);
      this.handleLocationEvents(socket);
      this.handleVolunteerEvents(socket);
      this.handleAlertEvents(socket);
    });
  }

  handleConnection(socket) {
    const { deviceId, userId } = socket.handshake.query;
    
    if (deviceId || userId) {
      this.connectedUsers.set(socket.id, {
        deviceId,
        userId,
        connectedAt: new Date(),
        socketId: socket.id
      });
      
      socket.emit('connected', {
        status: 'connected',
        socketId: socket.id,
        timestamp: new Date()
      });
      
      this.broadcastUserStatus(deviceId || userId, 'online');
    }
  }

  handleDisconnection(socket) {
    socket.on('disconnect', () => {
      const user = this.connectedUsers.get(socket.id);
      
      if (user) {
        this.broadcastUserStatus(user.deviceId || user.userId, 'offline');
        this.connectedUsers.delete(socket.id);
      }
      
      console.log(`🔌 Socket disconnected: ${socket.id}`);
    });
  }

  handleCaseEvents(socket) {
    // Join case room
    socket.on('join-case', async (caseId) => {
      socket.join(`case-${caseId}`);
      
      if (!this.caseRooms.has(caseId)) {
        this.caseRooms.set(caseId, new Set());
      }
      this.caseRooms.get(caseId).add(socket.id);
      
      console.log(`👤 ${socket.id} joined case-${caseId}`);
      
      // Send recent activity
      const recentActivity = await this.getRecentActivity(caseId);
      socket.emit('case-activity', recentActivity);
    });
    
    // Leave case room
    socket.on('leave-case', (caseId) => {
      socket.leave(`case-${caseId}`);
      this.caseRooms.get(caseId)?.delete(socket.id);
    });
    
    // New sighting
    socket.on('new-sighting', async (data) => {
      const { caseId, sighting } = data;
      
      // Broadcast to case room
      this.io.to(`case-${caseId}`).emit('sighting-added', {
        caseId,
        sighting,
        timestamp: new Date()
      });
      
      // Check for nearby volunteers
      await this.alertNearbyVolunteers(caseId, sighting);
    });
    
    // Case update
    socket.on('case-update', async (data) => {
      const { caseId, updates } = data;
      
      this.io.to(`case-${caseId}`).emit('case-updated', {
        caseId,
        updates,
        timestamp: new Date()
      });
    });
  }

  handleLocationEvents(socket) {
    socket.on('update-location', async (data) => {
      const { location } = data;
      const user = this.connectedUsers.get(socket.id);
      
      if (user) {
        user.location = location;
        user.lastUpdated = new Date();
        
        // Update user in database
        if (user.userId) {
          await User.findByIdAndUpdate(user.userId, {
            'volunteerStatus.currentZone': {
              coordinates: [location.longitude, location.latitude],
              assignedAt: new Date()
            },
            lastSeen: new Date()
          });
        }
        
        // Notify relevant cases
        await this.checkProximityToCases(user, location);
      }
    });
    
    socket.on('track-volunteer', (volunteerId) => {
      const volunteer = this.findVolunteerById(volunteerId);
      if (volunteer) {
        socket.emit('volunteer-location', {
          volunteerId,
          location: volunteer.location,
          lastUpdated: volunteer.lastUpdated
        });
      }
    });
  }

  handleVolunteerEvents(socket) {
    socket.on('volunteer-status', async (data) => {
      const { status, zone } = data;
      const user = this.connectedUsers.get(socket.id);
      
      if (user) {
        user.volunteerStatus = status;
        user.currentZone = zone;
        
        // Broadcast to relevant cases
        if (zone) {
          this.io.to(`zone-${zone}`).emit('volunteer-update', {
            userId: user.userId || user.deviceId,
            status,
            timestamp: new Date()
          });
        }
      }
    });
    
    socket.on('search-progress', (data) => {
      const { caseId, zoneId, progress } = data;
      
      this.io.to(`case-${caseId}`).emit('search-update', {
        zoneId,
        progress,
        volunteerId: socket.id,
        timestamp: new Date()
      });
    });
  }

  handleAlertEvents(socket) {
    socket.on('send-alert', async (data) => {
      const { type, target, message, priority } = data;
      
      if (type === 'broadcast') {
        this.io.emit('alert', {
          type,
          message,
          priority,
          timestamp: new Date()
        });
      } else if (type === 'case') {
        this.io.to(`case-${target}`).emit('alert', {
          type,
          caseId: target,
          message,
          priority,
          timestamp: new Date()
        });
      } else if (type === 'volunteer') {
        const volunteerSocket = this.findVolunteerSocket(target);
        if (volunteerSocket) {
          this.io.to(volunteerSocket).emit('alert', {
            type,
            message,
            priority,
            timestamp: new Date()
          });
        }
      }
    });
  }

  async getRecentActivity(caseId) {
    const caseData = await Case.findOne({ caseId })
      .select('sightings updatedAt')
      .slice('sightings', -10);
    
    return {
      sightings: caseData?.sightings || [],
      lastUpdate: caseData?.updatedAt
    };
  }

  async alertNearbyVolunteers(caseId, sighting) {
    const nearbyVolunteers = await this.findNearbyVolunteers(
      sighting.location.coordinates,
      5 // 5km radius
    );
    
    for (const volunteer of nearbyVolunteers) {
      const socketId = this.findVolunteerSocket(volunteer.id);
      
      if (socketId) {
        this.io.to(socketId).emit('nearby-sighting', {
          caseId,
          sighting,
          distance: volunteer.distance,
          timestamp: new Date()
        });
      }
    }
  }

  async findNearbyVolunteers(coordinates, radiusKm) {
    const volunteers = [];
    
    for (const [socketId, user] of this.connectedUsers) {
      if (user.location) {
        const distance = this.calculateDistance(
          user.location.latitude,
          user.location.longitude,
          coordinates[1],
          coordinates[0]
        );
        
        if (distance <= radiusKm) {
          volunteers.push({
            id: user.userId || user.deviceId,
            socketId,
            distance
          });
        }
      }
    }
    
    return volunteers;
  }

  calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
  }

  async checkProximityToCases(user, location) {
    const nearbyCases = await Case.findNearby(
      [location.longitude, location.latitude],
      3
    );
    
    if (nearbyCases.length > 0) {
      const socketId = this.findUserSocket(user.userId || user.deviceId);
      
      if (socketId) {
        this.io.to(socketId).emit('nearby-cases', {
          cases: nearbyCases.map(c => ({
            caseId: c.caseId,
            distance: this.calculateDistance(
              location.latitude,
              location.longitude,
              c.lastSeen.location.coordinates[1],
              c.lastSeen.location.coordinates[0]
            ),
            priority: c.priority.level
          })),
          timestamp: new Date()
        });
      }
    }
  }

  findVolunteerSocket(volunteerId) {
    for (const [socketId, user] of this.connectedUsers) {
      if (user.userId === volunteerId || user.deviceId === volunteerId) {
        return socketId;
      }
    }
    return null;
  }

  findUserSocket(userId) {
    for (const [socketId, user] of this.connectedUsers) {
      if (user.userId === userId || user.deviceId === userId) {
        return socketId;
      }
    }
    return null;
  }

  findVolunteerById(volunteerId) {
    for (const user of this.connectedUsers.values()) {
      if (user.userId === volunteerId || user.deviceId === volunteerId) {
        return user;
      }
    }
    return null;
  }

  broadcastUserStatus(userId, status) {
    this.io.emit('user-status-change', {
      userId,
      status,
      timestamp: new Date()
    });
  }

  getConnectedCount() {
    return this.connectedUsers.size;
  }

  getRoomCount(caseId) {
    return this.caseRooms.get(caseId)?.size || 0;
  }
}

export default SocketHandler;
