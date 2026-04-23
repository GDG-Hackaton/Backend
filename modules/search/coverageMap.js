export class CoverageMapGenerator {
  constructor() {
    this.gridSize = 0.001; // Approximately 100m
  }

  async generateCoverageMap(caseId, searchActivities) {
    const grid = this.initializeGrid(caseId);
    
    for (const activity of searchActivities) {
      this.updateCoverage(grid, activity);
    }
    
    return {
      grid,
      statistics: this.calculateStatistics(grid),
      visualData: this.prepareVisualization(grid)
    };
  }

  initializeGrid(caseId) {
    // Create grid around case location
    return {
      cells: [],
      bounds: null,
      totalCells: 0,
      coveredCells: 0
    };
  }

  updateCoverage(grid, activity) {
    const { location, radius, type } = activity;
    
    // Mark cells as covered based on search activity
    const coverageLevel = this.getCoverageLevel(type);
    
    for (const cell of this.getCellsInRadius(grid, location, radius)) {
      cell.coverage = Math.max(cell.coverage || 0, coverageLevel);
      cell.lastSearched = activity.timestamp;
      cell.searchedBy = activity.userId;
    }
  }

  getCoverageLevel(searchType) {
    const levels = {
      'foot_search': 1.0,
      'vehicle_search': 0.7,
      'drone_search': 0.5,
      'reported_sighting': 0.3
    };
    
    return levels[searchType] || 0.5;
  }

  getCellsInRadius(grid, center, radiusKm) {
    const cells = [];
    const [centerLng, centerLat] = center;
    
    const latRange = radiusKm / 111; // Approximate degrees
    const lngRange = radiusKm / (111 * Math.cos(centerLat * Math.PI / 180));
    
    for (let lat = centerLat - latRange; lat <= centerLat + latRange; lat += this.gridSize) {
      for (let lng = centerLng - lngRange; lng <= centerLng + lngRange; lng += this.gridSize) {
        const distance = this.calculateDistance(centerLat, centerLng, lat, lng);
        
        if (distance <= radiusKm) {
          cells.push({
            coordinates: [lng, lat],
            distance
          });
        }
      }
    }
    
    return cells;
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

  calculateStatistics(grid) {
    const totalArea = grid.totalCells * this.gridSize * this.gridSize * 123; // Approximate km²
    const coveredArea = grid.coveredCells * this.gridSize * this.gridSize * 123;
    
    return {
      totalArea: totalArea.toFixed(2),
      coveredArea: coveredArea.toFixed(2),
      coveragePercentage: ((coveredArea / totalArea) * 100).toFixed(1),
      averageCoverageLevel: this.calculateAverageCoverage(grid),
      highCoverageZones: this.identifyHighCoverageZones(grid),
      lowCoverageZones: this.identifyLowCoverageZones(grid)
    };
  }

  calculateAverageCoverage(grid) {
    if (grid.cells.length === 0) return 0;
    
    const sum = grid.cells.reduce((acc, cell) => acc + (cell.coverage || 0), 0);
    return (sum / grid.cells.length).toFixed(2);
  }

  identifyHighCoverageZones(grid) {
    return grid.cells
      .filter(cell => cell.coverage > 0.7)
      .slice(0, 10);
  }

  identifyLowCoverageZones(grid) {
    return grid.cells
      .filter(cell => !cell.coverage || cell.coverage < 0.3)
      .slice(0, 10);
  }

  prepareVisualization(grid) {
    return {
      type: 'FeatureCollection',
      features: grid.cells.map(cell => ({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: cell.coordinates
        },
        properties: {
          coverage: cell.coverage || 0,
          color: this.getCoverageColor(cell.coverage || 0)
        }
      }))
    };
  }

  getCoverageColor(coverage) {
    if (coverage === 0) return '#EF4444'; // Red - not searched
    if (coverage < 0.3) return '#F59E0B'; // Orange - low coverage
    if (coverage < 0.6) return '#FBBF24'; // Yellow - medium coverage
    if (coverage < 0.8) return '#34D399'; // Light green - good coverage
    return '#10B981'; // Green - excellent coverage
  }
}

export default new CoverageMapGenerator();
