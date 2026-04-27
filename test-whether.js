import dotenv from 'dotenv';
dotenv.config();

import WeatherRiskService from './services/weatherRisk.js';

async function testWeather() {
  console.log('🌦️ Testing Weather Risk Engine...\n');
  
  // Test locations
  const locations = [
    { name: 'Addis Ababa', lat: 9.0320, lon: 38.7469 },
    { name: 'Bahir Dar', lat: 11.5742, lon: 37.3614 },
    { name: 'Mekelle', lat: 13.4967, lon: 39.4753 }
  ];
  
  for (const loc of locations) {
    console.log(`📍 ${loc.name} (${loc.lat}, ${loc.lon})`);
    
    const risk = await WeatherRiskService.assessRisk(loc.lat, loc.lon);
    
    console.log(`   Temp: ${risk.weather.temp}°C (feels like ${risk.weather.feelsLike}°C)`);
    console.log(`   Weather: ${risk.weather.description}`);
    console.log(`   Risk Score: ${risk.riskScore}/100 (${risk.riskLevel})`);
    console.log(`   Priority Boost: +${risk.priorityBoost}`);
    
    if (risk.details.length > 0) {
      console.log('   Details:');
      risk.details.forEach(d => console.log(`     ${d}`));
    }
    
    console.log('');
  }
}

testWeather();
