import * as turf from '@turf/turf';
import axios from 'axios';
import Case from '../modules/cases/Case.js';
import OSMRoutingService from '../modules/integrations/osmRouting.js';

class SearchStrategyEngine {
  constructor() {
    this.strategies = {
      URBAN: this.urbanStrategy.bind(this),
      SUBURBAN: this.suburbanStrategy.bind(this),
      RURAL: this.ruralStrategy.bind(this),
      DEFAULT: this.defaultStrategy.bind(this)
    };
    
    this.poiTypes = {
      URBAN: ['school', 'market', 'bus_station', 'church', 'mosque', 'hospital', 'mall'],
      SUBURBAN: ['school', 'market', 'bus_stop', 'church', 'mosque', 'clinic'],
      RURAL: ['school', 'water_source', 'market', 'church', 'mosque', 'main_road']
    };
  }

  /**
   * Generate complete search strategy for a case
   */
  async generateStrategy(caseOrId, options = {}) {
    const caseData =
      typeof caseOrId === 'string'
        ? await Case.findOne({ caseId: caseOrId })
        : caseOrId;

    if (!caseData) throw new Error('Case not found');
    
    const areaType = await this.detectAreaType(caseData.lastSeen?.location?.coordinates);
    const strategy = this.strategies[areaType] || this.strategies.DEFAULT;
    
    const baseStrategy = await strategy(caseData, options);
    
    // Enhance with AI predictions
    const enhanced = await this.enhanceWithAI(caseData, baseStrategy);
    
    // Generate search zones
    const zones = await this.generateSearchZones(caseData, enhanced);
    
    // Calculate probability scores
    const scoredZones = await this.calculateZoneProbabilities(caseData, zones);
    
    // Generate search patterns
    const patterns = this.generateSearchPatterns(scoredZones);
    
    return {
      caseId: caseData.caseId,
      areaType,
      strategy: enhanced,
      zones: scoredZones,
      patterns,
      timeline: this.generateTimeline(caseData),
      resourceAllocation: this.calculateResourceAllocation(caseData, scoredZones),
      priority: this.calculateStrategyPriority(caseData),
      generatedAt: new Date().toISOString()
    };
  }

  /**
   * Detect area type from coordinates
   */
  async detectAreaType(coordinates) {
    if (!coordinates) return 'DEFAULT';
    
    const [lng, lat] = coordinates;
    
    // Addis Ababa urban bounds
    const addisBounds = {
      north: 9.08, south: 8.94,
      east: 38.85, west: 38.65
    };
    
    if (lat >= addisBounds.south && lat <= addisBounds.north &&
        lng >= addisBounds.west && lng <= addisBounds.east) {
      return 'URBAN';
    }
    
    // Check for other major cities
    const cities = [
      { name: 'Bahir Dar', lat: 11.5742, lng: 37.3614, radius: 0.1 },
      { name: 'Mekelle', lat: 13.4967, lng: 39.4753, radius: 0.1 },
      { name: 'Dire Dawa', lat: 9.6009, lng: 41.8501, radius: 0.08 }
    ];
    
    for (const city of cities) {
      const distance = turf.distance(
        turf.point([lng, lat]),
        turf.point([city.lng, city.lat])
      );
      
      if (distance <= city.radius) {
        return 'URBAN';
      }
    }
    
    return 'RURAL';
  }

  /**
   * Urban search strategy
   */
  async urbanStrategy(caseData, options) {
    const hoursMissing = this.calculateHoursMissing(caseData);
    
    return {
      type: 'URBAN',
      baseRadius: hoursMissing < 3 ? 1 : hoursMissing < 12 ? 3 : 5,
      expansionRate: 1.5,
      focusAreas: [
        'transit_hubs',
        'markets',
        'religious_sites',
        'schools',
        'hospitals'
      ],
      searchMethods: [
        'foot_patrol',
        'cctv_request',
        'public_announcement',
        'social_media_blast',
        'transit_station_posters'
      ],
      timeMultipliers: {
        morning: 1.2,  // More active
        afternoon: 1.0,
        evening: 1.3,  // Rush hour
        night: 0.7     // Less movement
      }
    };
  }

  /**
   * Suburban search strategy
   */
  async suburbanStrategy(caseData, options) {
    const hoursMissing = this.calculateHoursMissing(caseData);
    
    return {
      type: 'SUBURBAN',
      baseRadius: hoursMissing < 3 ? 2 : hoursMissing < 12 ? 5 : 8,
      expansionRate: 1.3,
      focusAreas: [
        'community_centers',
        'schools',
        'local_markets',
        'bus_stops',
        'places_of_worship'
      ],
      searchMethods: [
        'vehicle_patrol',
        'door_to_door',
        'community_meeting',
        'local_radio',
        'neighborhood_watch'
      ],
      timeMultipliers: {
        morning: 1.1,
        afternoon: 0.9,
        evening: 1.2,
        night: 0.5
      }
    };
  }

  /**
   * Rural search strategy
   */
  async ruralStrategy(caseData, options) {
    const hoursMissing = this.calculateHoursMissing(caseData);
    
    return {
      type: 'RURAL',
      baseRadius: hoursMissing < 3 ? 5 : hoursMissing < 12 ? 10 : 20,
      expansionRate: 1.2,
      focusAreas: [
        'water_sources',
        'main_roads',
        'neighboring_villages',
        'farmlands',
        'grazing_areas'
      ],
      searchMethods: [
        'wide_area_search',
        'drone_surveillance',
        'volunteer_network',
        'vehicle_search',
        'checkpoint_alert'
      ],
      timeMultipliers: {
        morning: 1.0,
        afternoon: 1.0,
        evening: 0.8,
        night: 0.3
      }
    };
  }

  /**
   * Default search strategy
   */
  async defaultStrategy(caseData, options) {
    return {
      type: 'DEFAULT',
      baseRadius: 5,
      expansionRate: 1.4,
      focusAreas: ['last_seen_location'],
      searchMethods: ['standard_search'],
      timeMultipliers: { morning: 1, afternoon: 1, evening: 1, night: 1 }
    };
  }

  /**
   * Enhance strategy with AI predictions
   */
  async enhanceWithAI(caseData, baseStrategy) {
    const enhanced = { ...baseStrategy };
    
    // Age-based adjustments
    if (caseData.person?.age) {
      if (caseData.person.age < 12) {
        enhanced.baseRadius *= 0.7; // Children don't travel as far
        enhanced.focusAreas.push('playgrounds', 'schools', 'shops');
      } else if (caseData.person.age > 65) {
        enhanced.baseRadius *= 0.8; // Elderly travel less
        enhanced.focusAreas.push('clinics', 'pharmacies', 'benches');
      } else {
        enhanced.baseRadius *= 1.1; // Adults travel further
        enhanced.focusAreas.push('cafes', 'workplaces', 'friends_homes');
      }
    }
    
    // Weather impact
    if (caseData.weatherRisk) {
      if (caseData.weatherRisk.weather?.temp < 10) {
        enhanced.baseRadius *= 0.8; // Cold reduces movement
        enhanced.focusAreas.push('shelters', 'indoor_places');
      }
      if (caseData.weatherRisk.weather?.description?.includes('rain')) {
        enhanced.baseRadius *= 0.9;
        enhanced.focusAreas.push('covered_areas', 'bus_stops');
      }
    }
    
    // Time of day adjustment
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) enhanced.timeOfDay = 'morning';
    else if (hour >= 12 && hour < 17) enhanced.timeOfDay = 'afternoon';
    else if (hour >= 17 && hour < 21) enhanced.timeOfDay = 'evening';
    else enhanced.timeOfDay = 'night';
    
    enhanced.baseRadius *= enhanced.timeMultipliers[enhanced.timeOfDay];
    
    // Sightings-based adjustment
    if (caseData.sightings?.length > 0) {
      const movement = this.analyzeMovement(caseData.sightings);
      enhanced.movementDirection = movement.direction;
      enhanced.movementSpeed = movement.speed;
      enhanced.baseRadius += movement.totalDistance * 2;
    }
    
    return enhanced;
  }

  /**
   * Generate search zones
   */
  async generateSearchZones(caseData, strategy) {
    const zones = [];
    const center = caseData.lastSeen?.location?.coordinates || [38.7469, 9.0320];
    
    // Generate concentric zones
    const radii = [0.5, 1, 2, 3, 5].map(r => r * (strategy.baseRadius / 3));
    
    for (let i = 0; i < radii.length; i++) {
      const radius = radii[i];
      const priority = i === 0 ? 1 : i === 1 ? 2 : 3;
      
      // Create circular zone
      const circle = turf.circle(center, radius, { steps: 32, units: 'kilometers' });
      
      // Add POIs if high priority
      const pois = priority === 1 ? await this.getNearbyPOIs(center, radius, strategy.type) : [];
      
      zones.push({
        id: `zone-${i + 1}`,
        type: 'circle',
        label: `Search ring ${i + 1}`,
        center,
        radius,
        priority,
        color: priority === 1 ? '#EF4444' : priority === 2 ? '#F59E0B' : '#3B82F6',
        opacity: 0.3 - (i * 0.05),
        geometry: circle.geometry,
        pois,
        recommendedSearchers: priority === 1 ? 5 : priority === 2 ? 3 : 2,
        searchMethod: i === 0 ? 'intensive' : i === 1 ? 'thorough' : 'sweep',
        searchStatus: 'pending',
        searchedBy: '',
        searchedAt: null,
        notes: ''
      });
    }
    
    // Add directional zones if movement detected
    if (strategy.movementDirection) {
      const directionalZones = this.createDirectionalZones(
        center,
        strategy.movementDirection,
        strategy.movementSpeed || 5
      );
      zones.push(...directionalZones);
    }
    
    return zones;
  }

  /**
   * Create directional zones based on movement
   */
  createDirectionalZones(center, direction, speedKmh) {
    const zones = [];
    const hoursProjected = [0.5, 1, 2, 4];
    
    for (const hours of hoursProjected) {
      const distance = speedKmh * hours;
      
      // Project point in movement direction
      const projected = this.projectPoint(center, distance, direction);
      
      zones.push({
        id: `directional-${hours}h`,
        type: 'directional',
        label: `Projected movement ${hours}h`,
        center: projected,
        radius: distance * 0.3,
        priority: hours <= 1 ? 1 : 2,
        color: '#8B5CF6',
        geometry: turf.circle(projected, distance * 0.3, { units: 'kilometers' }).geometry,
        probability: Math.max(0.3, 1 - hours * 0.15),
        timeWindow: `${hours} hour${hours > 1 ? 's' : ''}`,
        recommendedSearchers: hours <= 1 ? 4 : 2,
        searchMethod: 'directional_sweep',
        searchStatus: 'pending',
        searchedBy: '',
        searchedAt: null,
        notes: ''
      });
    }
    
    return zones;
  }

  /**
   * Calculate zone probabilities
   */
  async calculateZoneProbabilities(caseData, zones) {
    const totalScore = zones.reduce((sum, z) => sum + this.calculateZoneScore(caseData, z), 0);
    
    return zones.map(zone => ({
      ...zone,
      rawScore: this.calculateZoneScore(caseData, zone),
      probability: 0,
      factors: this.getZoneFactors(caseData, zone)
    })).map(zone => ({
      ...zone,
      probability: (zone.rawScore / totalScore) * 100
    })).sort((a, b) => b.probability - a.probability);
  }

  /**
   * Calculate score for a zone
   */
  calculateZoneScore(caseData, zone) {
    let score = 100;
    
    // Priority multiplier
    if (zone.priority === 1) score *= 2;
    else if (zone.priority === 2) score *= 1.5;
    
    // Distance decay
    if (zone.radius) {
      score *= Math.exp(-zone.radius / 5);
    }
    
    // POI bonus
    if (zone.pois?.length > 0) {
      score *= 1 + (zone.pois.length * 0.1);
    }
    
    // Directional bonus
    if (zone.type === 'directional') {
      score *= zone.probability || 1.5;
    }
    
    // Age-specific adjustments
    if (caseData.person?.age < 12 && zone.pois?.some(p => p.type === 'school')) {
      score *= 1.5;
    }
    
    return Math.max(10, score);
  }

  /**
   * Get factors affecting zone probability
   */
  getZoneFactors(caseData, zone) {
    const factors = [];
    
    if (zone.priority === 1) factors.push('high_priority_zone');
    if (zone.type === 'directional') factors.push('movement_direction');
    if (zone.pois?.length > 0) factors.push(`${zone.pois.length}_points_of_interest`);
    
    return factors;
  }

  /**
   * Generate search patterns for zones
   */
  generateSearchPatterns(zones) {
    const patterns = [];
    
    for (const zone of zones) {
      if (zone.priority === 1) {
        patterns.push({
          zoneId: zone.id,
          pattern: 'spiral',
          startPoint: zone.center,
          coverage: 0.9,
          estimatedTime: zone.radius * 30 // minutes
        });
      } else if (zone.priority === 2) {
        patterns.push({
          zoneId: zone.id,
          pattern: 'grid',
          startPoint: zone.center,
          spacing: 0.1, // km
          coverage: 0.7,
          estimatedTime: zone.radius * 20
        });
      } else {
        patterns.push({
          zoneId: zone.id,
          pattern: 'radial',
          startPoint: zone.center,
          coverage: 0.5,
          estimatedTime: zone.radius * 15
        });
      }
    }
    
    return patterns;
  }

  /**
   * Generate search timeline
   */
  generateTimeline(caseData) {
    const now = new Date();
    const hoursMissing = this.calculateHoursMissing(caseData);
    
    const timeline = [
      { phase: 'immediate', hours: 0, action: 'Alert nearby volunteers', status: 'active' },
      { phase: 'initial', hours: 1, action: 'Search Zone 1 (high probability)', status: 'pending' },
      { phase: 'expanded', hours: 3, action: 'Search Zones 1-2, check transit hubs', status: 'pending' },
      { phase: 'extended', hours: 6, action: 'Full area search, media alert', status: 'pending' },
      { phase: 'wide', hours: 12, action: 'Expand to neighboring areas', status: 'pending' }
    ];
    
    return timeline.map(t => ({
      ...t,
      deadline: new Date(now.getTime() + t.hours * 60 * 60 * 1000),
      isOverdue: hoursMissing > t.hours
    }));
  }

  /**
   * Calculate resource allocation
   */
  calculateResourceAllocation(caseData, zones) {
    const allocation = {
      volunteers: 0,
      searchTeams: 0,
      vehicles: 0,
      drones: 0
    };
    
    // Base allocation by priority
    if (caseData.priority?.level === 'HIGH') {
      allocation.volunteers = 15;
      allocation.searchTeams = 4;
      allocation.vehicles = 3;
      allocation.drones = 2;
    } else if (caseData.priority?.level === 'MEDIUM') {
      allocation.volunteers = 8;
      allocation.searchTeams = 2;
      allocation.vehicles = 2;
      allocation.drones = 1;
    } else {
      allocation.volunteers = 4;
      allocation.searchTeams = 1;
      allocation.vehicles = 1;
      allocation.drones = 0;
    }
    
    // Adjust for age
    if (caseData.person?.age < 12 || caseData.person?.age > 65) {
      allocation.volunteers = Math.ceil(allocation.volunteers * 1.5);
    }
    
    // Weather adjustment
    if (caseData.weatherRisk?.riskLevel === 'CRITICAL') {
      allocation.volunteers = Math.ceil(allocation.volunteers * 1.5);
    }
    
    // Distribute across zones
    const zoneAllocations = zones.map(zone => ({
      zoneId: zone.id,
      volunteers: Math.ceil(allocation.volunteers * (zone.probability / 100)),
      priority: zone.priority
    }));
    
    return { total: allocation, byZone: zoneAllocations };
  }

  /**
   * Calculate strategy priority
   */
  calculateStrategyPriority(caseData) {
    const hoursMissing = this.calculateHoursMissing(caseData);
    
    if (hoursMissing < 3) return 'IMMEDIATE';
    if (hoursMissing < 12) return 'URGENT';
    if (hoursMissing < 24) return 'HIGH';
    if (hoursMissing < 72) return 'MEDIUM';
    return 'STANDARD';
  }

  /**
   * Get nearby points of interest
   */
  async getNearbyPOIs(center, radiusKm, areaType) {
    const poiTypes = this.poiTypes[areaType] || this.poiTypes.DEFAULT;
    const [lng, lat] = center;

    const query = `
      [out:json][timeout:20];
      (
        ${poiTypes
          .map(
            (type) =>
              `node(around:${Math.round(radiusKm * 1000)},${lat},${lng})[amenity=${type}];`,
          )
          .join("\n")}
      );
      out center 20;
    `;

    try {
      const response = await axios.post(
        "https://overpass-api.de/api/interpreter",
        query,
        {
          headers: { "Content-Type": "text/plain" },
          timeout: 15000,
        },
      );

      return (response.data?.elements || []).slice(0, 10).map((item) => {
        const poiLng = item.lon ?? item.center?.lon ?? lng;
        const poiLat = item.lat ?? item.center?.lat ?? lat;
        return {
          type: item.tags?.amenity || "unknown",
          name: item.tags?.name || null,
          distance: turf.distance(turf.point(center), turf.point([poiLng, poiLat])),
          bearing: turf.bearing(turf.point(center), turf.point([poiLng, poiLat])),
          priority:
            item.tags?.amenity === "school" || item.tags?.amenity === "hospital"
              ? "HIGH"
              : "MEDIUM",
          coordinates: [poiLng, poiLat],
        };
      });
    } catch (error) {
      return poiTypes.slice(0, 3).map(type => ({
        type,
        distance: radiusKm / 2,
        bearing: 0,
        priority: type === 'school' || type === 'hospital' ? 'HIGH' : 'MEDIUM'
      }));
    }
  }

  /**
   * Analyze movement from sightings
   */
  analyzeMovement(sightings) {
    if (sightings.length < 2) {
      return { direction: null, speed: null, totalDistance: 0 };
    }
    
    const sorted = [...sightings].sort((a, b) => 
      new Date(a.timestamp) - new Date(b.timestamp)
    );
    
    let totalDistance = 0;
    const directions = [];
    
    for (let i = 0; i < sorted.length - 1; i++) {
      const from = sorted[i].location.coordinates;
      const to = sorted[i + 1].location.coordinates;
      
      const distance = turf.distance(
        turf.point(from),
        turf.point(to)
      );
      
      const bearing = turf.bearing(
        turf.point(from),
        turf.point(to)
      );
      
      totalDistance += distance;
      directions.push(bearing);
    }
    
    const timeDiff = (new Date(sorted[sorted.length - 1].timestamp) - 
                      new Date(sorted[0].timestamp)) / (1000 * 60 * 60);
    
    const speed = timeDiff > 0 ? totalDistance / timeDiff : null;
    const direction = directions.length > 0 ? 
      directions.reduce((a, b) => a + b, 0) / directions.length : null;
    
    return { direction, speed, totalDistance };
  }

  /**
   * Project point by distance and bearing
   */
  projectPoint(center, distanceKm, bearingDegrees) {
    return turf.destination(
      turf.point(center),
      distanceKm,
      bearingDegrees,
      { units: 'kilometers' }
    ).geometry.coordinates;
  }

  /**
   * Calculate hours missing
   */
  calculateHoursMissing(caseData) {
    const timestamp = caseData.lastSeen?.timestamp || caseData.createdAt;
    return (Date.now() - new Date(timestamp).getTime()) / (1000 * 60 * 60);
  }
}

export default new SearchStrategyEngine();
