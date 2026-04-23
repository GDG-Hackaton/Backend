import axios from 'axios';
import 'dotenv/config'
export class OSMRoutingService {
  constructor() {
    this.baseURL = 'https://router.project-osrm.org/route/v1';
    this.profile = 'foot';
  }

  async getRoute(start, end, options = {}) {
    try {
      const { profile = this.profile, alternatives = true, steps = true } = options;
      
      const coordinates = `${start[0]},${start[1]};${end[0]},${end[1]}`;
      
      const response = await axios.get(`${this.baseURL}/${profile}/${coordinates}`, {
        params: {
          alternatives,
          steps,
          geometries: 'geojson',
          overview: 'full'
        }
      });
      
      return this.parseRouteResponse(response.data);
    } catch (error) {
      console.error('OSRM routing failed:', error);
      return this.getFallbackRoute(start, end);
    }
  }

  async getRouteWithWaypoints(points, options = {}) {
    try {
      const coordinates = points.map(p => `${p[0]},${p[1]}`).join(';');
      
      const response = await axios.get(`${this.baseURL}/${this.profile}/${coordinates}`, {
        params: {
          geometries: 'geojson',
          overview: 'full',
          steps: true
        }
      });
      
      return this.parseRouteResponse(response.data);
    } catch (error) {
      console.error('OSRM waypoint routing failed:', error);
      return this.getFallbackWaypointRoute(points);
    }
  }

  parseRouteResponse(data) {
    if (!data.routes || data.routes.length === 0) {
      return null;
    }
    
    const route = data.routes[0];
    
    return {
      distance: route.distance, 
      duration: route.duration, 
      geometry: route.geometry,
      legs: route.legs,
      waypoints: data.waypoints,
      alternatives: data.routes.slice(1).map(r => ({
        distance: r.distance,
        duration: r.duration,
        geometry: r.geometry
      }))
    };
  }

  getFallbackRoute(start, end) {
    const distance = this.calculateDirectDistance(start, end);
    
    return {
      distance: distance * 1000, 
      duration: distance * 12 * 60, 
      geometry: {
        type: 'LineString',
        coordinates: [start, end]
      },
      isFallback: true
    };
  }

  getFallbackWaypointRoute(points) {
    const segments = [];
    let totalDistance = 0;
    
    for (let i = 0; i < points.length - 1; i++) {
      const distance = this.calculateDirectDistance(points[i], points[i + 1]);
      totalDistance += distance;
      segments.push({
        start: points[i],
        end: points[i + 1],
        distance
      });
    }
    
    return {
      distance: totalDistance * 1000,
      duration: totalDistance * 12 * 60,
      geometry: {
        type: 'LineString',
        coordinates: points
      },
      segments,
      isFallback: true
    };
  }

  calculateDirectDistance(start, end) {
    const [lng1, lat1] = start;
    const [lng2, lat2] = end;
    
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
  }

  async getIsochrone(center, timeMinutes, options = {}) {
    try {
      // OSRM doesn't have direct isochrone API, we approximate
      const radius = (timeMinutes / 60) * 5; 
      
      return this.generateIsochronePolygon(center, radius);
    } catch (error) {
      console.error('Isochrone generation failed:', error);
      return null;
    }
  }

  generateIsochronePolygon(center, radiusKm) {
    const points = [];
    const steps = 12;
    
    for (let i = 0; i < steps; i++) {
      const angle = (i / steps) * 2 * Math.PI;
      const point = this.calculateOffset(center, radiusKm, angle * 180 / Math.PI);
      points.push(point);
    }
    
    points.push(points[0]); 
    
    return {
      type: 'Polygon',
      coordinates: [points]
    };
  }

  calculateOffset(coordinates, distanceKm, bearingDegrees) {
    const [lng, lat] = coordinates;
    const R = 6371;
    
    const bearing = bearingDegrees * Math.PI / 180;
    const d = distanceKm / R;
    
    const lat1 = lat * Math.PI / 180;
    const lng1 = lng * Math.PI / 180;
    
    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(d) +
      Math.cos(lat1) * Math.sin(d) * Math.cos(bearing)
    );
    
    const lng2 = lng1 + Math.atan2(
      Math.sin(bearing) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2)
    );
    
    return [lng2 * 180 / Math.PI, lat2 * 180 / Math.PI];
  }

  async findNearbyRoads(coordinates, radius = 100) {
    return [];
  }
}

export default new OSMRoutingService();
