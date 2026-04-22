import mongoose from 'mongoose';

const messageSchema = new mongoose.Schema({
  chatRoom: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ChatRoom',
    required: true,
  },
  
  sender: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  
  // Content types
  type: {
    type: String,
    enum: ['text', 'photo', 'voice', 'contact', 'system'],
    default: 'text',
  },
  
  content: {
    type: String,
    required: true,
  },
  
  // Additional metadata based on type
  metadata: {
    // For photos
    photoUrl: String,
    photoWidth: Number,
    photoHeight: Number,
    
    // For voice
    voiceUrl: String,
    voiceDuration: Number,
    
    // For contact
    contactType: String, // 'phone', 'telegram', 'whatsapp'
    contactValue: String,
    
    // For system messages
    systemAction: String, // 'user_joined', 'user_left', 'call_started', 'call_ended'
  },
  
  // Read status
  readBy: [{
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    readAt: Date,
  }],
}, {
  timestamps: true,
});

// Indexes
messageSchema.index({ chatRoom: 1, createdAt: -1 });
messageSchema.index({ sender: 1 });
messageSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 }); // 30 days TTL

// Mark as read by user
messageSchema.methods.markAsRead = async function(userId) {
  const alreadyRead = this.readBy.some(r => r.user.toString() === userId.toString());
  if (!alreadyRead) {
    this.readBy.push({
      user: userId,
      readAt: new Date(),
    });
    await this.save();
  }
};

export const Message = mongoose.model('Message', messageSchema);
