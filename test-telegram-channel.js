import "dotenv/config";

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHANNEL_ID = process.env.TELEGRAM_CHANNEL_ID;

async function testChannelConnection() {
  console.log('🧪 Testing Telegram Channel Connection...\n');
  console.log('Channel ID:', CHANNEL_ID);
  
  try {
    // Test 1: Send a simple message
    const response = await fetch(
      `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: CHANNEL_ID,
          text: `✅ *Reunite AI Bot Connected!*\n\n🕐 ${new Date().toLocaleString()}\n\n_The bot is now ready to broadcast missing person alerts to this channel._`,
          parse_mode: 'Markdown'
        })
      }
    );
    
    const data = await response.json();
    
    if (data.ok) {
      console.log('✅ Successfully sent message to channel!');
      console.log('Message ID:', data.result.message_id);
    } else {
      console.error('❌ Failed to send message:', data.description);
    }
    
    // Test 2: Get chat info
    const chatResponse = await fetch(
      `https://api.telegram.org/bot${BOT_TOKEN}/getChat?chat_id=${CHANNEL_ID}`
    );
    
    const chatData = await chatResponse.json();
    
    if (chatData.ok) {
      console.log('\n📋 Channel Information:');
      console.log('• Title:', chatData.result.title);
      console.log('• Type:', chatData.result.type);
      console.log('• ID:', chatData.result.id);
    }
    
  } catch (error) {
    console.error('Connection test failed:', error.message);
  }
}

testChannelConnection();
