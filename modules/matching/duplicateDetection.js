import crypto from 'crypto';

export class DuplicateDetector {
  constructor() {
    this.signatureCache = new Map();
  }

  async detectDuplicates(newCase, existingCases) {
    const newSignature = this.generateSignature(newCase);
    const duplicates = [];
    
    for (const existing of existingCases) {
      const existingSignature = this.generateSignature(existing);
      const similarity = this.compareSignatures(newSignature, existingSignature);
      
      if (similarity > 0.85) {
        duplicates.push({
          caseId: existing.caseId,
          similarity,
          type: similarity > 0.95 ? 'EXACT' : 'NEAR_DUPLICATE',
          mergedFields: this.getOverlappingFields(newCase, existing)
        });
      }
    }
    
    return duplicates;
  }

  generateSignature(caseData) {
    const coordinates =
      caseData.lastSeen?.location?.coordinates ||
      caseData.lastSeen?.coordinates ||
      [];
    const features = [
      caseData.person?.name?.toLowerCase() || '',
      caseData.person?.age?.toString() || '',
      caseData.person?.gender || '',
      coordinates.join(',') || '',
      new Date(caseData.lastSeen?.timestamp).toDateString() || ''
    ];
    
    const hash = crypto.createHash('sha256');
    hash.update(features.join('|'));
    return hash.digest('hex');
  }

  compareSignatures(sig1, sig2) {
    let matches = 0;
    const len = Math.min(sig1.length, sig2.length);
    
    for (let i = 0; i < len; i++) {
      if (sig1[i] === sig2[i]) matches++;
    }
    
    return matches / len;
  }

  getOverlappingFields(case1, case2) {
    const overlaps = [];
    
    const compareFields = ['name', 'age', 'gender', 'description'];
    
    for (const field of compareFields) {
      const val1 = case1.person?.[field];
      const val2 = case2.person?.[field];
      
      if (val1 && val2 && val1 === val2) {
        overlaps.push(field);
      }
    }
    
    return overlaps;
  }

  async mergeCases(primaryCaseId, duplicateCaseIds) {
    const { default: Case } = await import("../cases/Case.js");
    const primaryCase = await Case.findOne({ caseId: primaryCaseId });

    if (!primaryCase) {
      throw new Error("Primary case not found");
    }

    const duplicates = await Case.find({
      caseId: { $in: duplicateCaseIds, $ne: primaryCaseId },
    });

    for (const duplicate of duplicates) {
      const mergedSightings = [...(primaryCase.sightings || []), ...(duplicate.sightings || [])];
      const mergedVolunteers = [
        ...(primaryCase.assignedVolunteers || []),
        ...(duplicate.assignedVolunteers || []),
      ];

      primaryCase.sightings = mergedSightings;
      primaryCase.assignedVolunteers = mergedVolunteers;
      primaryCase.mergedFrom = [
        ...(primaryCase.mergedFrom || []),
        duplicate.caseId,
      ];

      duplicate.status = "merged";
      duplicate.mergedTo = primaryCase.caseId;
      await duplicate.save();
    }

    await primaryCase.save();

    return {
      primaryCaseId,
      mergedFrom: duplicates.map((item) => item.caseId),
      mergedAt: new Date(),
      mergedBy: 'system'
    };
  }
}

export default new DuplicateDetector();
