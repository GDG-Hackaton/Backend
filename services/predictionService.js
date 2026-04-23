class PredictionService {
  constructor() {
    // Historical data for learning (in production, this would come from a database)
    this.historicalOutcomes = [];
  }

  predictCaseOutcome(caseData) {
    const features = this.extractFeatures(caseData);
    const baseScore = this.calculateBaseScore(features);
    const adjustedScore = this.adjustForHistoricalData(features, baseScore);

    return {
      prediction: this.scoreToPrediction(adjustedScore),
      score: Math.round(adjustedScore),
      confidence: this.calculateConfidence(features),
      reasons: this.generateReasons(features),
      features: features,
      generatedAt: new Date(),
    };
  }

  extractFeatures(caseData) {
    return {
      // Demographic factors
      isChild: caseData.person?.age && caseData.person.age <= 12,
      isElderly: caseData.person?.age && caseData.person.age >= 60,
      isVulnerable:
        caseData.person?.age &&
        (caseData.person.age <= 5 || caseData.person.age >= 80),

      // Medical factors
      hasMedicalCondition: caseData.urgencyIndicators?.includes("medical"),
      hasDisability: caseData.person?.disabilities?.length > 0,

      // Time factors
      hasRecentSighting:
        caseData.lastSeenTime &&
        Date.now() - new Date(caseData.lastSeenTime).getTime() <
          24 * 60 * 60 * 1000, // Within 24 hours
      timeSinceLastSeen: caseData.lastSeenTime
        ? Math.floor(
            (Date.now() - new Date(caseData.lastSeenTime).getTime()) /
              (1000 * 60 * 60),
          )
        : null,

      // Location factors
      hasPreciseLocation:
        caseData.lastSeen?.location?.coordinates?.length === 2,
      isUrbanArea:
        caseData.lastSeen?.location?.address
          ?.toLowerCase()
          .includes("addis ababa") ||
        caseData.lastSeen?.location?.address?.toLowerCase().includes("city"),

      // Case characteristics
      hasPhoto: caseData.person?.imageUrl,
      hasClothingDescription: caseData.person?.clothing?.length > 0,
      hasDistinguishingFeatures:
        caseData.person?.distinguishingFeatures?.length > 0,

      // Priority indicators
      isHighPriority: caseData.priority?.level === "HIGH",
      isUrgent: caseData.urgencyIndicators?.includes("urgent"),

      // Environmental factors
      weatherRisk: caseData.weatherRisk?.level === "HIGH",
      timeOfDay: this.getTimeOfDay(caseData.lastSeenTime),
    };
  }

  calculateBaseScore(features) {
    let score = 50; // Base score

    // Demographic weights
    if (features.isChild) score += 25;
    if (features.isElderly) score += 20;
    if (features.isVulnerable) score += 15;

    // Medical weights
    if (features.hasMedicalCondition) score += 20;
    if (features.hasDisability) score += 15;

    // Time weights
    if (features.hasRecentSighting) score += 15;
    if (features.timeSinceLastSeen !== null) {
      if (features.timeSinceLastSeen < 24) score += 10;
      else if (features.timeSinceLastSeen < 72) score += 5;
      else score -= 10; // Older cases less urgent
    }

    // Location weights
    if (features.hasPreciseLocation) score += 10;
    if (!features.isUrbanArea) score += 5; // Rural areas harder to search

    // Evidence weights
    if (features.hasPhoto) score += 15;
    if (features.hasClothingDescription) score += 5;
    if (features.hasDistinguishingFeatures) score += 5;

    // Priority weights
    if (features.isHighPriority) score += 20;
    if (features.isUrgent) score += 15;

    // Environmental weights
    if (features.weatherRisk) score += 10;
    if (features.timeOfDay === "night") score += 5; // Night time more dangerous

    return Math.max(0, Math.min(100, score));
  }

  adjustForHistoricalData(features, baseScore) {
    // In a real implementation, this would query historical case data
    // For now, we'll use simple adjustments based on patterns

    let adjustment = 0;

    // Adjust based on similar historical cases
    if (features.isChild && features.hasRecentSighting) {
      adjustment += 10; // Children found quickly historically
    }

    if (features.isElderly && !features.hasMedicalCondition) {
      adjustment -= 5; // Elderly without medical issues sometimes wander
    }

    return Math.max(0, Math.min(100, baseScore + adjustment));
  }

  scoreToPrediction(score) {
    if (score >= 75) return "high"; // Likely to be found quickly
    if (score >= 50) return "medium"; // Standard case
    return "low"; // May take longer
  }

  calculateConfidence(features) {
    let confidence = 0.5; // Base confidence

    // More evidence = higher confidence
    if (features.hasPhoto) confidence += 0.1;
    if (features.hasClothingDescription) confidence += 0.05;
    if (features.hasDistinguishingFeatures) confidence += 0.05;
    if (features.hasPreciseLocation) confidence += 0.1;
    if (features.hasRecentSighting) confidence += 0.1;

    // Demographic factors add confidence
    if (features.isChild || features.isElderly) confidence += 0.05;

    return Math.min(0.95, confidence);
  }

  generateReasons(features) {
    const reasons = [];

    if (features.isChild) reasons.push("child or young person");
    if (features.isElderly) reasons.push("elderly or vulnerable adult");
    if (features.hasMedicalCondition) reasons.push("medical urgency");
    if (features.isUrgent) reasons.push("urgent search priority");
    if (features.hasRecentSighting)
      reasons.push("recent sighting or timestamp");
    if (features.hasPhoto) reasons.push("photo available for identification");
    if (features.hasPreciseLocation) reasons.push("precise location known");
    if (features.weatherRisk) reasons.push("adverse weather conditions");
    if (features.timeOfDay === "night") reasons.push("last seen at night");

    return reasons;
  }

  getTimeOfDay(timestamp) {
    if (!timestamp) return "unknown";

    const hour = new Date(timestamp).getHours();
    if (hour >= 6 && hour < 12) return "morning";
    if (hour >= 12 && hour < 18) return "afternoon";
    if (hour >= 18 && hour < 22) return "evening";
    return "night";
  }

  // Method to learn from resolved cases
  recordOutcome(caseData, actualOutcome, resolutionTime) {
    this.historicalOutcomes.push({
      features: this.extractFeatures(caseData),
      outcome: actualOutcome, // 'found', 'not_found', etc.
      resolutionTime, // hours to resolution
      timestamp: new Date(),
    });

    // Keep only recent historical data
    if (this.historicalOutcomes.length > 1000) {
      this.historicalOutcomes = this.historicalOutcomes.slice(-1000);
    }
  }
}

export const predictionService = new PredictionService();
