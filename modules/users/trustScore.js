export class TrustScoreCalculator {
  constructor() {
    this.weights = {
      reportAccuracy: 0.4,
      volunteerActivity: 0.3,
      reportFrequency: 0.15,
      communityFeedback: 0.15
    };
  }

  calculateTrustScore(user) {
    const scores = {
      reportAccuracy: this.calculateReportAccuracy(user),
      volunteerActivity: this.calculateVolunteerActivity(user),
      reportFrequency: this.calculateReportFrequency(user),
      communityFeedback: this.calculateCommunityFeedback(user)
    };

    const totalScore = Object.entries(this.weights).reduce((total, [factor, weight]) => {
      return total + (scores[factor] * weight);
    }, 0);

    return {
      score: Math.round(totalScore),
      level: this.getTrustLevel(totalScore),
      breakdown: scores,
      lastUpdated: new Date()
    };
  }

  calculateReportAccuracy(user) {
    const reports = user.reports || [];
    if (reports.length === 0) return 50;

    const accurateReports = reports.filter(r => r.wasAccurate).length;
    const accuracy = (accurateReports / reports.length) * 100;

    // Bonus for volume
    const volumeBonus = Math.min(reports.length * 2, 20);

    return Math.min(accuracy + volumeBonus, 100);
  }

  calculateVolunteerActivity(user) {
    const hours = user.trustScore?.volunteerHours || 0;
    const searches = user.volunteerStatus?.totalSearches || 0;

    if (hours === 0 && searches === 0) return 30;

    let score = 50;
    score += Math.min(hours * 2, 30);
    score += Math.min(searches * 5, 20);

    return Math.min(score, 100);
  }

  calculateReportFrequency(user) {
    const reports = user.reports || [];
    if (reports.length === 0) return 40;

    const firstReport = new Date(reports[0]?.createdAt || Date.now());
    const lastReport = new Date(reports[reports.length - 1]?.createdAt || Date.now());
    const daysActive = Math.max(1, (lastReport - firstReport) / (1000 * 60 * 60 * 24));

    const frequency = reports.length / daysActive;

    if (frequency > 1) return 100;
    if (frequency > 0.5) return 80;
    if (frequency > 0.1) return 60;
    return 40;
  }

  calculateCommunityFeedback(user) {
    const feedback = user.communityFeedback || [];
    if (feedback.length === 0) return 50;

    const positive = feedback.filter(f => f.rating > 0).length;
    return (positive / feedback.length) * 100;
  }

  getTrustLevel(score) {
    if (score >= 80) return 'HIGHLY_TRUSTED';
    if (score >= 60) return 'TRUSTED';
    if (score >= 40) return 'NEUTRAL';
    if (score >= 20) return 'LOW_TRUST';
    return 'UNTRUSTED';
  }

  async updateUserTrustScore(user) {
    const trustData = this.calculateTrustScore(user);
    
    user.trustScore = {
      value: trustData.score,
      level: trustData.level,
      breakdown: trustData.breakdown,
      lastCalculated: trustData.lastUpdated
    };

    await user.save();
    return trustData;
  }
}

export default new TrustScoreCalculator();
