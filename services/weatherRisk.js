import axios from 'axios';
import "dotenv/config"

class WeatherRiskService {
  constructor() {
    this.apiKey = process.env.OPENWEATHER_API_KEY;
    this.baseURL = 'https://api.openweathermap.org/data/2.5';
  }

  /**
   * Get current weather and calculate risk score
   */
  async assessRisk(lat, lon) {
    try {
      if (!this.apiKey) {
        console.warn('⚠️ OpenWeatherMap API key not configured');
        return this.getDefaultRisk();
      }

      const response = await axios.get(`${this.baseURL}/weather`, {
        params: {
          lat,
          lon,
          appid: this.apiKey,
          units: 'metric'
        }
      });

      const data = response.data;
      return this.calculateRisk(data);
      
    } catch (error) {
      console.error('Weather API error:', error.message);
      return this.getDefaultRisk();
    }
  }

  /**
   * Calculate risk score based on weather conditions
   */
  calculateRisk(weatherData) {
    let riskScore = 0;
    const riskFactors = [];
    const details = [];

    const temp = weatherData.main.temp;
    const weather = weatherData.weather[0];
    const wind = weatherData.wind;
    const visibility = weatherData.visibility;
    const isNight = this.isNighttime(weatherData);

    // Temperature risks (Hypothermia / Heat stroke)
    if (temp < 5) {
      riskScore += 35;
      riskFactors.push('extreme_cold');
      details.push(`❄️ Extreme cold: ${temp}°C - Hypothermia risk`);
    } else if (temp < 10) {
      riskScore += 25;
      riskFactors.push('cold');
      details.push(`🌡️ Cold: ${temp}°C - Dress warmly`);
    } else if (temp > 35) {
      riskScore += 30;
      riskFactors.push('extreme_heat');
      details.push(`🔥 Extreme heat: ${temp}°C - Dehydration risk`);
    } else if (temp > 30) {
      riskScore += 15;
      riskFactors.push('hot');
      details.push(`☀️ Hot: ${temp}°C - Stay hydrated`);
    }

    // Precipitation risks
    const weatherMain = weather.main.toLowerCase();
    const weatherDesc = weather.description;

    if (weatherMain.includes('rain')) {
      riskScore += 30;
      riskFactors.push('rain');
      details.push(`🌧️ Rain: ${weatherDesc} - Reduced visibility, slippery conditions`);
    } else if (weatherMain.includes('snow')) {
      riskScore += 40;
      riskFactors.push('snow');
      details.push(`❄️ Snow: ${weatherDesc} - Extreme cold exposure risk`);
    } else if (weatherMain.includes('thunderstorm')) {
      riskScore += 45;
      riskFactors.push('storm');
      details.push(`⛈️ Thunderstorm: ${weatherDesc} - Dangerous conditions`);
    } else if (weatherMain.includes('drizzle')) {
      riskScore += 15;
      riskFactors.push('drizzle');
      details.push(`💧 Drizzle: ${weatherDesc}`);
    }

    // Wind risks
    if (wind.speed > 15) {
      riskScore += 20;
      riskFactors.push('strong_wind');
      details.push(`💨 Strong wind: ${wind.speed} m/s`);
    } else if (wind.speed > 10) {
      riskScore += 10;
      riskFactors.push('windy');
      details.push(`🍃 Windy: ${wind.speed} m/s`);
    }

    // Visibility risks
    if (visibility < 1000) {
      riskScore += 25;
      riskFactors.push('low_visibility');
      details.push(`🌫️ Low visibility: ${visibility}m - Search difficulty increased`);
    } else if (visibility < 3000) {
      riskScore += 10;
      riskFactors.push('reduced_visibility');
      details.push(`🌁 Reduced visibility: ${visibility}m`);
    }

    // Nighttime risk (harder to search)
    if (isNight) {
      riskScore += 20;
      riskFactors.push('nighttime');
      details.push(`🌙 Nighttime - Limited visibility for search`);
    }

    // Cap risk score at 100
    riskScore = Math.min(riskScore, 100);

    return {
      riskScore,
      riskLevel: this.getRiskLevel(riskScore),
      riskFactors,
      details,
      weather: {
        temp: Math.round(temp),
        feelsLike: Math.round(weatherData.main.feels_like),
        humidity: weatherData.main.humidity,
        description: weatherDesc,
        icon: weather.icon,
        windSpeed: wind.speed,
        visibility,
        isNight,
        location: weatherData.name
      },
      priorityBoost: this.calculatePriorityBoost(riskScore)
    };
  }

  /**
   * Check if it's nighttime based on sunrise/sunset
   */
  isNighttime(weatherData) {
    const now = Math.floor(Date.now() / 1000);
    const sunrise = weatherData.sys.sunrise;
    const sunset = weatherData.sys.sunset;
    
    return now < sunrise || now > sunset;
  }

  /**
   * Get risk level label
   */
  getRiskLevel(score) {
    if (score >= 70) return 'CRITICAL';
    if (score >= 50) return 'HIGH';
    if (score >= 30) return 'MEDIUM';
    if (score >= 10) return 'LOW';
    return 'MINIMAL';
  }

  /**
   * Calculate priority boost based on weather risk
   */
  calculatePriorityBoost(riskScore) {
    if (riskScore >= 70) return 30;
    if (riskScore >= 50) return 20;
    if (riskScore >= 30) return 10;
    if (riskScore >= 10) return 5;
    return 0;
  }

  /**
   * Default risk when API fails
   */
  getDefaultRisk() {
    return {
      riskScore: 0,
      riskLevel: 'UNKNOWN',
      riskFactors: ['weather_unavailable'],
      details: ['⚠️ Weather data unavailable'],
      weather: {
        temp: null,
        description: 'Unknown',
        icon: 'unknown'
      },
      priorityBoost: 0
    };
  }

  /**
   * Format weather alert for Telegram/UI
   */
  formatWeatherAlert(riskData) {
    if (!riskData.weather.temp) return null;
    
    const emoji = this.getWeatherEmoji(riskData.weather.icon);
    
    return {
      short: `${emoji} ${riskData.weather.temp}°C, ${riskData.weather.description}`,
      detailed: riskData.details.join('\n'),
      riskBadge: `⚠️ ${riskData.riskLevel} WEATHER RISK (+${riskData.priorityBoost} priority)`
    };
  }

  /**
   * Get emoji for weather icon
   */
  getWeatherEmoji(icon) {
    const emojiMap = {
      '01d': '☀️', '01n': '🌙',
      '02d': '⛅', '02n': '☁️',
      '03d': '☁️', '03n': '☁️',
      '04d': '☁️', '04n': '☁️',
      '09d': '🌧️', '09n': '🌧️',
      '10d': '🌦️', '10n': '🌧️',
      '11d': '⛈️', '11n': '⛈️',
      '13d': '❄️', '13n': '❄️',
      '50d': '🌫️', '50n': '🌫️'
    };
    return emojiMap[icon] || '🌡️';
  }
}

export default new WeatherRiskService();
