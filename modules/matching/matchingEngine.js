import natural from "natural";
import { calculateDistance } from "../../utils/geoUtils.js";
import Case from "../cases/Case.js";
import ConfidenceScorer from "./confidenceScoring.js";
import DuplicateDetector from "./duplicateDetection.js";
import { metricsService } from "../../services/metricsService.js";

const { JaroWinklerDistance, LevenshteinDistance } = natural;

export class MatchingEngine {
  constructor() {
    this.weights = {
      location: 0.25,
      clothing: 0.2,
      temporal: 0.15,
      demographics: 0.15,
      description: 0.1,
      visual: 0.15,
    };
  }

  async findMatches(newCaseOrId, existingCases = null) {
    const newCase =
      typeof newCaseOrId === "string"
        ? await Case.findOne({ caseId: newCaseOrId })
        : newCaseOrId;

    if (!newCase) {
      throw new Error("Case not found for matching");
    }

    const candidates =
      existingCases ||
      (await Case.find({
        caseId: { $ne: newCase.caseId },
        status: { $in: ["active", "pending_verification", "resolved"] },
      })
        .sort({ createdAt: -1 })
        .limit(250));

    const matches = [];

    const duplicates = await DuplicateDetector.detectDuplicates(
      newCase,
      candidates,
    );
    const duplicateMap = new Map(duplicates.map((d) => [d.caseId, d]));

    for (const existing of candidates) {
      if (existing.caseId === newCase.caseId) continue;

      const scores = await this.calculateScores(newCase, existing);
      const totalScore = this.calculateWeightedScore(scores);
      const confidence = ConfidenceScorer.calculateConfidence(existing);
      const duplicateSignal = duplicateMap.get(existing.caseId);
      const boostedScore = Math.min(
        1,
        totalScore +
          (duplicateSignal ? 0.08 : 0) +
          ((confidence?.score || 0) / 100) * 0.03,
      );

      if (boostedScore > 0.65) {
        matches.push({
          caseId: existing.caseId,
          score: boostedScore,
          confidence: this.getConfidenceBand(boostedScore),
          matchFactors: this.getMatchFactors(scores),
          duplicateSignal: duplicateSignal
            ? {
                type: duplicateSignal.type,
                similarity: duplicateSignal.similarity,
              }
            : null,
          suggestedAction: this.getSuggestedAction(boostedScore),
        });
      }
    }

    const sortedMatches = matches.sort((a, b) => b.score - a.score);
    if (sortedMatches.length > 0) {
      metricsService.recordMatchFound();
    }

    if (newCase._id) {
      await Case.updateOne(
        { _id: newCase._id },
        {
          $set: {
            "matching.potentialMatches": sortedMatches
              .slice(0, 10)
              .map((m) => ({
                caseId: m.caseId,
                score: Math.round(m.score * 100) / 100,
                reasons: m.matchFactors.map((f) => f.factor),
              })),
            "matching.lastMatched": new Date(),
          },
        },
      );
    }

    return sortedMatches;
  }

  async calculateScores(newCase, existing) {
    return {
      location: await this.locationScore(newCase, existing),
      clothing: this.clothingScore(newCase, existing),
      temporal: this.temporalScore(newCase, existing),
      demographics: this.demographicsScore(newCase, existing),
      description: this.descriptionScore(newCase, existing),
      visual: this.visualScore(newCase, existing),
    };
  }

  visualScore(newCase, existing) {
    const left = newCase.person?.embedding;
    const right = existing.person?.embedding;

    if (
      !Array.isArray(left) ||
      !Array.isArray(right) ||
      left.length === 0 ||
      right.length === 0 ||
      left.length !== right.length
    ) {
      return 0.35;
    }

    let dot = 0;
    let magLeft = 0;
    let magRight = 0;

    for (let i = 0; i < left.length; i += 1) {
      dot += left[i] * right[i];
      magLeft += left[i] * left[i];
      magRight += right[i] * right[i];
    }

    if (magLeft === 0 || magRight === 0) {
      return 0.35;
    }

    const cosine = dot / Math.sqrt(magLeft * magRight);
    return Math.max(0, Math.min(1, cosine));
  }

  async locationScore(newCase, existing) {
    const newCoords =
      newCase.lastSeen?.location?.coordinates || newCase.lastSeen?.coordinates;
    const existingCoords =
      existing.lastSeen?.location?.coordinates ||
      existing.lastSeen?.coordinates;
    if (!newCoords || !existingCoords) {
      return 0;
    }

    const distance = calculateDistance(
      newCoords[1],
      newCoords[0],
      existingCoords[1],
      existingCoords[0],
    );

    if (distance < 0.5) return 1.0;
    if (distance < 2) return 0.8;
    if (distance < 5) return 0.5;
    if (distance < 10) return 0.3;
    return 0.1;
  }

  clothingScore(newCase, existing) {
    const newClothing = newCase.person?.clothing || [];
    const existingClothing = existing.person?.clothing || [];

    if (newClothing.length === 0 || existingClothing.length === 0) {
      return 0.3;
    }

    let matches = 0;
    const totalItems = Math.max(newClothing.length, existingClothing.length);

    for (const item of newClothing) {
      for (const existingItem of existingClothing) {
        const similarity = JaroWinklerDistance(
          item.toLowerCase(),
          existingItem.toLowerCase(),
        );
        if (similarity > 0.8) {
          matches++;
          break;
        }
      }
    }

    return matches / totalItems;
  }

  temporalScore(newCase, existing) {
    const newTime = new Date(newCase.lastSeen?.timestamp || newCase.createdAt);
    const existingTime = new Date(
      existing.lastSeen?.timestamp || existing.createdAt,
    );

    const hoursDiff = Math.abs(newTime - existingTime) / (1000 * 60 * 60);

    if (hoursDiff < 1) return 1.0;
    if (hoursDiff < 6) return 0.8;
    if (hoursDiff < 24) return 0.5;
    if (hoursDiff < 72) return 0.3;
    return 0.1;
  }

  demographicsScore(newCase, existing) {
    let score = 0;
    let factors = 0;

    if (newCase.person?.age && existing.person?.age) {
      const ageDiff = Math.abs(newCase.person.age - existing.person.age);
      if (ageDiff <= 2) score += 1.0;
      else if (ageDiff <= 5) score += 0.7;
      else if (ageDiff <= 10) score += 0.4;
      factors++;
    }

    if (newCase.person?.gender && existing.person?.gender) {
      if (newCase.person.gender === existing.person.gender) {
        score += 1.0;
      }
      factors++;
    }

    return factors > 0 ? score / factors : 0.3;
  }

  descriptionScore(newCase, existing) {
    const newDesc = (newCase.person?.description || "").toLowerCase();
    const existingDesc = (existing.person?.description || "").toLowerCase();

    if (!newDesc || !existingDesc) return 0.3;

    const similarity = JaroWinklerDistance(newDesc, existingDesc);
    return Math.max(0.2, similarity);
  }

  calculateWeightedScore(scores) {
    return Object.entries(this.weights).reduce((total, [key, weight]) => {
      return total + scores[key] * weight;
    }, 0);
  }

  getConfidenceBand(score) {
    if (score >= 0.85) return "VERY_HIGH";
    if (score >= 0.75) return "HIGH";
    if (score >= 0.65) return "MEDIUM";
    return "LOW";
  }

  getMatchFactors(scores) {
    const factors = [];
    for (const [factor, score] of Object.entries(scores)) {
      if (score > 0.7) {
        factors.push({
          factor,
          score,
          weight: this.weights[factor],
        });
      }
    }
    return factors.sort((a, b) => b.score - a.score);
  }

  getSuggestedAction(score) {
    if (score >= 0.85) return "MERGE_CASES";
    if (score >= 0.75) return "LINK_CASES";
    if (score >= 0.65) return "FLAG_FOR_REVIEW";
    return "MONITOR";
  }

  async mergeCases(primaryCaseId, duplicateCaseId, adminUserId) {
    const primaryCase = await Case.findOne({ caseId: primaryCaseId });
    const duplicateCase = await Case.findOne({ caseId: duplicateCaseId });

    if (!primaryCase || !duplicateCase) {
      throw new Error("One or both cases not found");
    }

    // Merge sightings
    if (duplicateCase.sightings && duplicateCase.sightings.length > 0) {
      primaryCase.sightings = [
        ...(primaryCase.sightings || []),
        ...duplicateCase.sightings,
      ];
    }

    // Merge volunteer assignments
    if (
      duplicateCase.volunteerAssignments &&
      duplicateCase.volunteerAssignments.length > 0
    ) {
      primaryCase.volunteerAssignments = [
        ...(primaryCase.volunteerAssignments || []),
        ...duplicateCase.volunteerAssignments,
      ];
    }

    // Update metadata
    primaryCase.mergedCases = [
      ...(primaryCase.mergedCases || []),
      {
        caseId: duplicateCase.caseId,
        mergedAt: new Date(),
        mergedBy: adminUserId,
      },
    ];

    // Mark duplicate as merged
    duplicateCase.status = "merged";
    duplicateCase.mergedInto = primaryCase.caseId;

    await primaryCase.save();
    await duplicateCase.save();

    return {
      primaryCase: primaryCase.caseId,
      mergedCase: duplicateCase.caseId,
      totalSightings: primaryCase.sightings?.length || 0,
    };
  }
}

export default new MatchingEngine();
