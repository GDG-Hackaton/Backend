import { calculateDistance } from '../../utils/geoUtils.js';

export class ZoneAssignmentEngine {
  constructor() {
    this.assignmentStrategies = {
      NEAREST: 'nearest',
      BALANCED: 'balanced',
      PRIORITY: 'priority'
    };
  }

  async assignZones(volunteers, zones, strategy = 'BALANCED') {
    const assignments = [];
    const availableVolunteers = [...volunteers.filter(v => v.isAvailable)];
    const unassignedZones = [...zones.sort((a, b) => b.priority - a.priority)];
    
    switch (strategy) {
      case 'NEAREST':
        return this.nearestAssignment(availableVolunteers, unassignedZones);
      case 'PRIORITY':
        return this.priorityAssignment(availableVolunteers, unassignedZones);
      case 'BALANCED':
      default:
        return this.balancedAssignment(availableVolunteers, unassignedZones);
    }
  }

  async nearestAssignment(volunteers, zones) {
    const assignments = [];
    
    for (const zone of zones) {
      let nearestVolunteer = null;
      let minDistance = Infinity;
      
      for (const volunteer of volunteers) {
        if (volunteer.assignedZones >= 3) continue;
        
        const distance = calculateDistance(
          volunteer.location[1], volunteer.location[0],
          zone.center[1], zone.center[0]
        );
        
        if (distance < minDistance) {
          minDistance = distance;
          nearestVolunteer = volunteer;
        }
      }
      
      if (nearestVolunteer) {
        assignments.push({
          volunteerId: nearestVolunteer.id,
          zoneId: zone.id,
          zone,
          distance: minDistance,
          assignedAt: new Date()
        });
        
        nearestVolunteer.assignedZones = (nearestVolunteer.assignedZones || 0) + 1;
      }
    }
    
    return assignments;
  }

  async balancedAssignment(volunteers, zones) {
    const assignments = [];
    const volunteerLoads = new Map();
    
    volunteers.forEach(v => volunteerLoads.set(v.id, 0));
    
    for (const zone of zones) {
      const availableVolunteers = volunteers.filter(v => 
        volunteerLoads.get(v.id) < 3
      );
      
      if (availableVolunteers.length === 0) break;
      
      const scoredVolunteers = availableVolunteers.map(v => ({
        ...v,
        score: this.calculateVolunteerScore(v, zone)
      }));
      
      const bestVolunteer = scoredVolunteers.sort((a, b) => b.score - a.score)[0];
      
      assignments.push({
        volunteerId: bestVolunteer.id,
        zoneId: zone.id,
        zone,
        score: bestVolunteer.score,
        assignedAt: new Date()
      });
      
      volunteerLoads.set(bestVolunteer.id, volunteerLoads.get(bestVolunteer.id) + 1);
    }
    
    return assignments;
  }

  async priorityAssignment(volunteers, zones) {
    const highPriorityZones = zones.filter(z => z.priority === 1);
    const experiencedVolunteers = volunteers.filter(v => v.trustScore > 70);
    
    const priorityAssignments = await this.nearestAssignment(
      experiencedVolunteers.length > 0 ? experiencedVolunteers : volunteers,
      highPriorityZones
    );
    
    const remainingZones = zones.filter(z => z.priority > 1);
    const remainingVolunteers = volunteers.filter(v => 
      !priorityAssignments.some(a => a.volunteerId === v.id)
    );
    
    const otherAssignments = await this.balancedAssignment(
      remainingVolunteers,
      remainingZones
    );
    
    return [...priorityAssignments, ...otherAssignments];
  }

  calculateVolunteerScore(volunteer, zone) {
    let score = 0;
    
    // Distance score (closer is better)
    const distance = calculateDistance(
      volunteer.location[1], volunteer.location[0],
      zone.center[1], zone.center[0]
    );
    score += Math.max(0, 50 - distance * 10);
    
    // Trust score (more trusted is better)
    score += (volunteer.trustScore || 50) * 0.3;
    
    // Experience score
    score += Math.min(volunteer.completedSearches || 0, 20) * 0.5;
    
    // Zone familiarity
    if (volunteer.familiarZones?.includes(zone.id)) {
      score += 15;
    }
    
    return score;
  }

  async optimizeAssignments(currentAssignments, newVolunteers, completedZones) {
    const activeAssignments = currentAssignments.filter(a => 
      !completedZones.includes(a.zoneId)
    );
    
    const availableZones = activeAssignments.map(a => a.zone);
    const reassignments = await this.balancedAssignment(
      newVolunteers,
      availableZones
    );
    
    return {
      keep: activeAssignments,
      reassign: reassignments
    };
  }

  generateAssignmentReport(assignments) {
    const report = {
      totalAssignments: assignments.length,
      byVolunteer: {},
      byPriority: { 1: 0, 2: 0, 3: 0 },
      coverageStats: {
        totalArea: 0,
        assignedArea: 0
      }
    };
    
    for (const assignment of assignments) {
      // Count by volunteer
      report.byVolunteer[assignment.volunteerId] = 
        (report.byVolunteer[assignment.volunteerId] || 0) + 1;
      
      // Count by priority
      report.byPriority[assignment.zone.priority]++;
      
      // Calculate area
      const zoneArea = Math.PI * Math.pow(assignment.zone.radius, 2);
      report.coverageStats.assignedArea += zoneArea;
    }
    
    return report;
  }
}

export default new ZoneAssignmentEngine();
