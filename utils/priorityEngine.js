import WeatherRiskService from "../services/weatherRisk";
export async function calculatePriority(caseData) {
  let score = 50;
  const factors = [];
  
  // Age priority
  if (caseData.person?.age) {
    if (caseData.person.age < 12) {
      score += 30;
      factors.push('child');
    } else if (caseData.person.age > 65) {
      score += 25;
      factors.push('elderly');
    }
  }
  
  // Time sensitivity
  if (caseData.lastSeen?.timestamp) {
    const hoursMissing = (Date.now() - new Date(caseData.lastSeen.timestamp)) / (1000 * 60 * 60);
    
    if (hoursMissing < 3) {
      score += 20;
      factors.push('critical_time');
    } else if (hoursMissing > 48) {
      score += 15;
      factors.push('extended_missing');
    }
  }
  
  // Medical conditions
  if (caseData.person?.medicalConditions?.length) {
    score += 40;
    factors.push('medical');
  }
  
  // Weather conditions (if integrated)
  if (caseData.lastSeen?.location?.coordinates) {
    const [lng, lat] = caseData.lastSeen.location.coordinates;
    
    const weatherRisk = await WeatherRiskService.assessRisk(lat, lng);
    
    if (weatherRisk.priorityBoost > 0) {
      score += weatherRisk.priorityBoost;
      factors.push(...weatherRisk.riskFactors);
      
      // Store weather data in case for later use
      caseData.weatherRisk = {
        score: weatherRisk.riskScore,
        level: weatherRisk.riskLevel,
        factors: weatherRisk.riskFactors,
        details: weatherRisk.details,
        weather: weatherRisk.weather,
        boost: weatherRisk.priorityBoost
      };
    }
  }
  
  const finalScore = Math.min(score, 100);
  
  return {
    score: finalScore,
    level: finalScore >= 80 ? 'HIGH' : finalScore >= 50 ? 'MEDIUM' : 'LOW',
    factors,
    weatherRisk: caseData.weatherRisk || null
  };
}

export function recalculatePriorities() {
  // Batch recalculation for all active cases
}
