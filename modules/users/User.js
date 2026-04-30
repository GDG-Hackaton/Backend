import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  deviceId: { 
    type: String, 
    unique: true,
    sparse: true,
  },
  
  name: {
    type: String,
    trim: true,
    minlength: 2,
    maxlength: 50,
  },
  email: {
    type: String,
    unique: true,
    lowercase: true,
    trim: true,
    sparse: true,
  },
  phone: String,
  telegramId: String,
  telegramChatId: String,
  username: String,
  telegramData: mongoose.Schema.Types.Mixed,
  lastActivity: Date,
  whatsappId: String,
  password: {
    type: String,
    minlength: 6,
    select: false,
  },
  authProvider: {
    type: String,
    enum: ['email', 'phone', 'google'],
    default: 'email',
  },
  isVerified: {
    type: Boolean,
    default: false,
  },
  verificationToken: String,
  verificationExpires: Date,
  resetPasswordToken: String,
  resetPasswordExpires: Date,
  role: {
    type: String,
    enum: ['ADMIN', 'COORDINATOR', 'VERIFIED_VOLUNTEER', 'REPORTER', 'PUBLIC', 'user', 'admin', 'moderator'],
    default: 'user',
  },
  status: {
    type: String,
    enum: ['active', 'suspended', 'deleted'],
    default: 'active',
  },
  
  trustScore: {
    value: { type: Number, default: 50, min: 0, max: 100 },
    reportsCount: { type: Number, default: 0 },
    accurateReports: { type: Number, default: 0 },
    volunteerHours: { type: Number, default: 0 },
    lastCalculated: Date
  },
  
  volunteerStatus: {
    isAvailable: { type: Boolean, default: false },
    currentZone: {
      coordinates: [Number],
      assignedAt: Date
    },
    lastActive: Date,
    totalSearches: { type: Number, default: 0 }
  },
  isVolunteer: {
    type: Boolean,
    default: false,
  },
  location: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point',
    },
    coordinates: {
      type: [Number],
      default: undefined,
    },
  },
  
  reports: [{
    caseId: String,
    createdAt: Date,
    wasAccurate: Boolean
  }],
  
  notifications: {
    telegram: { type: Boolean, default: false },
    push: { type: Boolean, default: true },
    sms: { type: Boolean, default: false },
    whatsapp: { type: Boolean, default: false }
  },
  refreshTokens: [{
    token: String,
    createdAt: { type: Date, default: Date.now },
    device: String,
    ip: String,
  }],

  activityLog: [{
    event: String,
    details: mongoose.Schema.Types.Mixed,
    timestamp: { type: Date, default: Date.now }
  }],
  
  createdAt: { type: Date, default: Date.now },
  lastSeen: { type: Date, default: Date.now },
  lastLogin: Date,
});

// Update trust score based on report accuracy
userSchema.methods.updateTrustScore = async function(wasAccurate) {
  this.trustScore.reportsCount += 1;
  if (wasAccurate) {
    this.trustScore.accurateReports += 1;
  }
  
  const accuracy = this.trustScore.accurateReports / this.trustScore.reportsCount;
  const volumeBonus = Math.min(this.trustScore.reportsCount * 2, 20);
  const volunteerBonus = Math.min(this.trustScore.volunteerHours / 10, 10);
  
  this.trustScore.value = Math.min(
    (accuracy * 70) + volumeBonus + volunteerBonus,
    100
  );
  
  this.trustScore.lastCalculated = new Date();
  return this.save();
};

// Find or create user by device ID
userSchema.statics.findOrCreate = async function(deviceId, userData = {}) {
  let user = await this.findOne({ deviceId });
  
  if (!user) {
    user = await this.create({
      deviceId,
      ...userData
    });
  }
  
  user.lastSeen = new Date();
  await user.save();
  
  return user;
};

userSchema.methods.addActivity = async function(event, details = {}) {
  this.activityLog.push({ event, details, timestamp: new Date() });
  this.lastSeen = new Date();
  return this.save();
};

userSchema.index({ location: '2dsphere' });

const User = mongoose.models.User || mongoose.model('User', userSchema);

export default User;
