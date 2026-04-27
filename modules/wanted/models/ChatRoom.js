import mongoose from 'mongoose';

const chatRoomSchema = new mongoose.Schema({
  claim: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Claim',
    required: true,
    unique: true,
  },
  
  participants: [{
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    profile: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'WantedProfile',
      required: true,
    },
    role: {
      type: String,
      enum: ['poster', 'claimant'],
      required: true,
    },
    lastRead: {
      type: Date,
      default: Date.now,
    },
    hasLeft: {
      type: Boolean,
      default: false,
    },
  }],
  
  // Settings
  isGroupChat: {
    type: Boolean,
    default: false,
  },
  
  maxParticipants: {
    type: Number,
    default: 2,
  },
  
  // Video Calls
  videoCalls: [{
    roomId: {
      type: String,
      required: true,
    },
    startedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    startedAt: Date,
    endedAt: Date,
    duration: Number, // in seconds
    participants: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    }],
  }],
  
  // Metadata
  expiresAt: {
    type: Date,
    default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
  },
  
  lastMessageAt: {
    type: Date,
    default: Date.now,
  },
}, {
  timestamps: true,
});

// Indexes
chatRoomSchema.index({ 'participants.user': 1 });
chatRoomSchema.index({ lastMessageAt: -1 });
chatRoomSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Get unread count for a user
chatRoomSchema.methods.getUnreadCount = async function(userId) {
  const participant = this.participants.find(p => p.user.toString() === userId.toString());
  if (!participant) return 0;
  
  const Message = mongoose.model('Message');
  return await Message.countDocuments({
    chatRoom: this._id,
    createdAt: { $gt: participant.lastRead },
    sender: { $ne: userId },
  });
};

// Check if user is participant
chatRoomSchema.methods.isParticipant = function(userId) {
  return this.participants.some(p => 
    p.user.toString() === userId.toString() && !p.hasLeft
  );
};

export const ChatRoom = mongoose.model('ChatRoom', chatRoomSchema);
