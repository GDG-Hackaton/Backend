import { calculateDistance, getBoundingBox } from '../../utils/geoUtils.js';

export class SearchStrategyEngine {
  constructor() {
    this.strategies = {
      URBAN: this.urbanStrategy,
      SUBURBAN: this.suburbanStrategy,
      RURAL: this.ruralStrategy,
      DEFAULT: this.defaultStrategy
    };
  }

  async generateStrategy(caseData, contextData = {}) {
    const areaType = await this.detectAreaType(caseData.lastSeen?.coordinates);
    const strategy = this.strategies[areaType] || this.strategies.DEFAULT;
    
    const baseStrategy = strategy(caseData, contextData);
    
    return {
      ...baseStrategy,
      priorityZones: await this.calculatePriorityZones(caseData, baseStrategy),
      searchRadius: this.calculateSearchRadius(caseData),
      recommendedResources: this.calculateResources(caseData),
      timeline: this.generateTimeline(caseData)
    };
  }

  async detectAreaType(coordinates) {
    if (!coordinates) return 'DEFAULT';
    
    // Simplified detection - in production, use population density API
    const [lng, lat] = coordinates;
    
    // Addis Ababa urban bounds (approximate)
    const urbanBounds = {
      north: 9.08, south: 8.94,
      east: 38.85, west: 38.65
    };
    
    if (lat >= urbanBounds.south && lat <= urbanBounds.north &&
        lng >= urbanBounds.west && lng <= urbanBounds.east) {
      return 'URBAN';
    }
    
    return 'SUBURBAN';
  }

  urbanStrategy(caseData, context) {
    return {
      type: 'URBAN',
      zones: [
        { radius: 0.5, priority: 1, coverage: 'HIGH' },
        { radius: 1.0, priority: 2, coverage: 'MEDIUM' },
        { radius: 2.0, priority: 3, coverage: 'LOW' }
      ],
      focusPoints: [
        'transit_station',
        'market',
        'school',
        'religious_building'
      ],
      methods: ['foot_patrol', 'cctv_review', 'public_announcement']
    };
  }

  suburbanStrategy(caseData, context) {
    return {
      type: 'SUBURBAN',
      zones: [
        { radius: 1.0, priority: 1, coverage: 'HIGH' },
        { radius: 3.0, priority: 2, coverage: 'MEDIUM' },
        { radius: 5.0, priority: 3, coverage: 'LOW' }
      ],
      focusPoints: [
        'shopping_center',
        'community_center',
        'park',
        'main_road'
      ],
      methods: ['vehicle_patrol', 'door_to_door', 'community_alert']
    };
  }

  ruralStrategy(caseData, context) {
    return {
      type: 'RURAL',
      zones: [
        { radius: 3.0, priority: 1, coverage: 'HIGH' },
        { radius: 7.0, priority: 2, coverage: 'MEDIUM' },
        { radius: 15.0, priority: 3, coverage: 'LOW' }
      ],
      focusPoints: [
        'water_source',
        'main_road',
        'village_center'
      ],
      methods: ['wide_search', 'aerial_support', 'volunteer_network']
    };
  }

  defaultStrategy(caseData, context) {
    return {
      type: 'DEFAULT',
      zones: [
        { radius: 1.0, priority: 1, coverage: 'HIGH' },
        { radius: 3.0, priority: 2, coverage: 'MEDIUM' }
      ],
      focusPoints: ['last_seen_location'],
      methods: ['standard_search']
    };
  }

  async calculatePriorityZones(caseData, strategy) {
    const zones = [];
    const baseLocation = caseData.lastSeen?.coordinates;
    
    if (!baseLocation) return zones;
    
    for (const zone of strategy.zones) {
      const directions = [0, 45, 90, 135, 180, 225, 270, 315];
      
      for (const direction of directions) {
        zones.push({
          center: this.calculateOffset(baseLocation, zone.radius * 0.7, direction),
          radius: zone.radius * 0.5,
          priority: zone.priority,
          direction
        });
      }
    }
    
    // Add movement-based zones if we have sightings
    if (caseData.sightings?.length > 1) {
      const movementZones = this.calculateMovementZones(caseData);
      zones.push(...movementZones);
    }
    
    return zones.sort((a, b) => a.priority - b.priority);
  }

  calculateOffset(coordinates, distanceKm, directionDegrees) {
    const [lng, lat] = coordinates;
    const earthRadius = 6371;
    
    const bearing = (directionDegrees * Math.PI) / 180;
    const angularDistance = distanceKm / earthRadius;
    
    const lat1 = (lat * Math.PI) / 180;
    const lng1 = (lng * Math.PI) / 180;
    
    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(angularDistance) +
      Math.cos(lat1) * Math.sin(angularDistance) * Math.cos(bearing)
    );
    
    const lng2 = lng1 + Math.atan2(
      Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(lat1),
      Math.cos(angularDistance) - Math.sin(lat1) * Math.sin(lat2)
    );
    
    return [
      (lng2 * 180) / Math.PI,
      (lat2 * 180) / Math.PI
    ];
  }

  calculateMovementZones(caseData) {
    const zones = [];
    const sightings = caseData.sightings.sort((a, b) => 
      new Date(a.timestamp) - new Date(b.timestamp)
    );
    
    for (let i = 0; i < sightings.length - 1; i++) {
      const from = sightings[i].location.coordinates;
      const to = sightings[i + 1].location.coordinates;
      
      const direction = this.calculateBearing(from, to);
      const distance = calculateDistance(from[1], from[0], to[1], to[0]);
      
      // Project forward
      const projected = this.calculateOffset(to, distance * 0.5, direction);
      
      zones.push({
        center: projected,
        radius: distance * 0.3,
        priority: 1,
        type: 'projected_movement'
      });
    }
    
    return zones;
  }

  calculateBearing(from, to) {
    const [lng1, lat1] = from;
    const [lng2, lat2] = to;
    
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const lat1Rad = lat1 * Math.PI / 180;
    const lat2Rad = lat2 * Math.PI / 180;
    
    const y = Math.sin(dLng) * Math.cos(lat2Rad);
    const x = Math.cos(lat1Rad) * Math.sin(lat2Rad) -
              Math.sin(lat1Rad) * Math.cos(lat2Rad) * Math.cos(dLng);
    
    let bearing = Math.atan2(y, x) * 180 / Math.PI;
    bearing = (bearing + 360) % 360;
    
    return bearing;
  }

  calculateSearchRadius(caseData) {
    const hoursMissing = (Date.now() - new Date(caseData.lastSeen?.timestamp || caseData.createdAt)) / (1000 * 60 * 60);
    
    let baseRadius = 1;
    
    if (caseData.person?.age < 12) baseRadius *= 0.7;
    if (caseData.person?.age > 65) baseRadius *= 0.8;
    
    baseRadius *= Math.pow(1.5, Math.min(hoursMissing / 6, 4));
    
    return Math.min(baseRadius, 20);
  }

  calculateResources(caseData) {
    const priority = caseData.priority?.level;
    const baseResources = {
      volunteers: priority === 'HIGH' ? 10 : 5,
      searchTeams: priority === 'HIGH' ? 3 : 1,
      vehicles: priority === 'HIGH' ? 2 : 1
    };
    
    if (caseData.person?.age < 12) {
      baseResources.volunteers *= 1.5;
    }
    
    return baseResources;
  }

  generateTimeline(caseData) {
    const now = new Date();
    const timeline = [
      { time: 0, action: 'Initial response', status: 'COMPLETED' },
      { time: 1, action: 'Search zone 1', status: 'IN_PROGRESS' },
      { time: 3, action: 'Expand to zone 2', status: 'PENDING' },
      { time: 6, action: 'Full area coverage', status: 'PENDING' },
      { time: 12, action: 'Re-evaluate strategy', status: 'PENDING' }
    ];
    
    return timeline.map(item => ({
      ...item,
      deadline: new Date(now.getTime() + item.time * 60 * 60 * 1000)
    }));
  }
}

export default new SearchStrategyEngine();
