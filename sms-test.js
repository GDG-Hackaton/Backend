import 'dotenv/config';


import SMSGatewayService from './services/smsGateway.js';

async function testSMS() {
  console.log('📱 Testing SMS Gateway...\n');
  console.log('Status:', SMSGatewayService.getStatus());
  
  // Test validation
  console.log('\n📋 Phone Validation:');
  const testPhones = ['0911223344', '+251911223344', '095057739', '12345'];
  for (const phone of testPhones) {
    const result = SMSGatewayService.validatePhoneNumber(phone);
    console.log(`  ${phone} → ${result.valid ? '✅ ' + result.number : '❌ ' + result.error}`);
  }
  
  // Send test SMS (TextBelt free tier - 1 per day)
  console.log('\n📤 Sending test SMS via TextBelt (free)...');
  const result = await SMSGatewayService.sendSMS(
    '0970536639',
    'Reunite Test: Your SMS gateway is working! Track at reuniteai.org'
  );
  
  if (result.success) {
    console.log('✅ SMS sent successfully!');
    console.log('  Provider:', result.provider);
    console.log('  Message ID:', result.messageId);
    console.log('  Remaining today:', result.quotaRemaining);
  } else {
    console.log('❌ SMS failed:', result.error);
  }
}

testSMS();
