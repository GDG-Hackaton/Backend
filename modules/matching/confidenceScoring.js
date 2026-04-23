export class ConfidenceScorer {
  constructor() {
    this.factors = {
      dataCompleteness: 0.25,
      sourceReliability: 0.25,
      temporalFreshness: 0.20,
      locationAccuracy: 0.15,
      mediaQuality: 0.15
    };
  }

  calculateConfidence(caseData) {
    const scores = {
      dataCompleteness: this.scoreCompleteness(caseData),
      sourceReliability: this.scoreSourceReliability(caseData),
      temporalFreshness: this.scoreTemporalFreshness(caseData),
      locationAccuracy: this.scoreLocationAccuracy(caseData),
      mediaQuality: this.scoreMediaQuality(caseData)
    };
    
    const totalScore = Object.entries(this.factors).reduce((total, [factor, weight]) => {
      return total + (scores[factor] * weight);
    }, 0);
    
    return {
      score: Math.round(totalScore * 100),
      level: this.getConfidenceLevel(totalScore),
      breakdown: scores,
      recommendations: this.getRecommendations(scores)
    };
  }

  scoreCompleteness(caseData) {
    let score = 0;
    let total = 0;
    
    const fields = [
      { path: 'person.name', weight: 1 },
      { path: 'person.age', weight: 1 },
      { path: 'person.gender', weight: 0.5 },
      { path: 'person.clothing', weight: 1 },
      { path: 'person.description', weight: 1 },
      { path: 'lastSeen.coordinates', weight: 2 },
      { path: 'lastSeen.timestamp', weight: 1 },
      { path: 'person.imageUrl', weight: 1.5 }
    ];
    
    for (const field of fields) {
      const value = this.getNestedValue(caseData, field.path);
      total += field.weight;
      if (value && (Array.isArray(value) ? value.length > 0 : true)) {
        score += field.weight;
      }
    }
    
    return score / total;
  }

  scoreSourceReliability(caseData) {
    const trustScore = caseData.reportedBy?.trustScore || 50;
    const reportsCount = caseData.reportedBy?.reportsCount || 0;
    
    let reliability = trustScore / 100;
    
    if (reportsCount > 10) reliability *= 1.1;
    if (reportsCount < 3) reliability *= 0.9;
    
    return Math.min(reliability, 1);
  }

  scoreTemporalFreshness(caseData) {
    const timestamp = new Date(caseData.lastSeen?.timestamp || caseData.createdAt);
    const hoursAgo = (Date.now() - timestamp) / (1000 * 60 * 60);
    
    if (hoursAgo < 1) return 1.0;
    if (hoursAgo < 6) return 0.9;
    if (hoursAgo < 24) return 0.7;
    if (hoursAgo < 72) return 0.5;
    if (hoursAgo < 168) return 0.3;
    return 0.1;
  }

  scoreLocationAccuracy(caseData) {
    const accuracy = caseData.lastSeen?.accuracy || 100;
    
    if (accuracy < 10) return 1.0;
    if (accuracy < 50) return 0.8;
    if (accuracy < 100) return 0.6;
    if (accuracy < 500) return 0.4;
    return 0.2;
  }

  scoreMediaQuality(caseData) {
    if (!caseData.person?.imageUrl) return 0.5;
    
    let score = 0.7;
    
    if (caseData.person.imageUrl.includes('base64')) {
      const sizeInMB = caseData.person.imageUrl.length * 0.75 / (1024 * 1024);
      if (sizeInMB > 1) score += 0.2;
      if (sizeInMB > 5) score += 0.1;
    }
    
    return Math.min(score, 1);
  }

  getConfidenceLevel(score) {
    if (score >= 0.8) return 'HIGH';
    if (score >= 0.6) return 'MEDIUM';
    if (score >= 0.4) return 'LOW';
    return 'VERY_LOW';
  }

  getRecommendations(scores) {
    const recommendations = [];
    
    if (scores.dataCompleteness < 0.6) {
      recommendations.push('Add more details about the person');
    }
    if (scores.locationAccuracy < 0.5) {
      recommendations.push('Provide more precise location');
    }
    if (scores.mediaQuality < 0.5) {
      recommendations.push('Upload a clearer photo');
    }
    
    return recommendations;
  }

  getNestedValue(obj, path) {
    return path.split('.').reduce((current, key) => current?.[key], obj);
  }
}

export default new ConfidenceScorer();
