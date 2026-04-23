import dotenv from 'dotenv';
dotenv.config();

import OpenRouterService from './services/openRouterService.js';
import { intelligentExtraction } from './modules/ai/extractionLogic.js';

async function testOpenRouter() {
  console.log('🧪 Testing OpenRouter Free Model Fallback...\n');
  
  const testText = 'My 8-year-old son Abdi is missing. Last seen near Bole wearing red hoodie and blue jeans. He has been gone for 2 hours. Please help find him!';
  
  console.log('📝 Test text:', testText.substring(0, 80) + '...');
  console.log('\n🤖 Running extraction with automatic fallback...\n');
  
  try {
    const result = await intelligentExtraction(testText);
    
    console.log('✅ Extraction successful!');
    console.log('  Service:', result.extractionMetadata?.service);
    console.log('  Model:', result.extractionMetadata?.model || 'N/A');
    console.log('  Confidence:', result.extractionMetadata?.confidenceScore + '%');
    console.log('  Priority:', result.extractionMetadata?.priorityLevel);
    console.log('\n📋 Extracted data:');
    console.log('  Name:', result.name);
    console.log('  Age:', result.age);
    console.log('  Clothing:', result.clothing?.join(', '));
    console.log('  Location:', result.lastSeenLocation);
    
  } catch (error) {
    console.error('❌ Extraction failed:', error.message);
  }
  
  // Show model stats
  console.log('\n📊 Model Statistics:');
  const stats = OpenRouterService.getStats();
  for (const [model, data] of Object.entries(stats)) {
    console.log(`  ${model}:`);
    console.log(`    Success: ${data.success}, Failures: ${data.failure}`);
    console.log(`    Success Rate: ${data.successRate}%`);
    console.log(`    Avg Time: ${data.avgTime}ms`);
  }
}

testOpenRouter();
