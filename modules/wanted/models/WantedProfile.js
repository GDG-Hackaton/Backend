import mongoose from 'mongoose';

const wantedProfileSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
  },
  
  // Identity
  realName: {
    type: String,
    required: [true, 'Real name is required'],
    trim: true,
    maxlength: [100, 'Name cannot exceed 100 characters'],
  },
  
  displayName: {
    type: String,
    trim: true,
    maxlength: [100, 'Display name cannot exceed 100 characters'],
  },
  
  avatarUrl: {
    type: String,
    trim: true,
  },

  identityPhotoUrl: {
    type: String,
    trim: true,
  },

  identityPhotoStatus: {
    type: String,
    enum: ['not_submitted', 'submitted', 'verified', 'rejected'],
    default: 'not_submitted',
  },
  
  // Heritage
  isEthiopianHeritage: {
    type: Boolean,
    default: true,
  },
  
  // Location - Free text for global cities
  connectionCity: {
    type: String,
    required: [true, 'Connection city is required'],
    trim: true,
    maxlength: [100, 'City name cannot exceed 100 characters'],
  },
  
  connectionCountry: {
    type: String,
    trim: true,
    maxlength: [100, 'Country name cannot exceed 100 characters'],
  },
  
  // Contact Information
  phoneNumber: {
    type: String,
    sparse: true,
  },
  
  phoneVerified: {
    type: Boolean,
    default: false,
  },
  
  // Trust System
  trustScore: {
    type: Number,
    default: 50,
    min: 0,
    max: 100,
  },
  
  successfulReconnections: {
    type: Number,
    default: 0,
  },
  
  verifiedReconnector: {
    type: Boolean,
    default: false,
  },
  
  // Language Preference
  preferredLanguage: {
    type: String,
    enum: ['en', 'am'],
    default: 'en',
  },
  
  // Privacy Settings
  privacySettings: {
    showInSearch: {
      type: Boolean,
      default: true,
    },
    allowNotifications: {
      type: Boolean,
      default: true,
    },
  },
  
  // Metadata
  lastActive: {
    type: Date,
    default: Date.now,
  },
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
});

// Indexes
wantedProfileSchema.index({ connectionCity: 1 });
wantedProfileSchema.index({ trustScore: -1 });

// Virtual for full location
wantedProfileSchema.virtual('location').get(function() {
  if (this.connectionCountry) {
    return `${this.connectionCity}, ${this.connectionCountry}`;
  }
  return this.connectionCity;
});

// Update lastActive on profile access
wantedProfileSchema.methods.updateActivity = async function() {
  this.lastActive = new Date();
  await this.save();
};

// Calculate trust score
wantedProfileSchema.methods.calculateTrustScore = function() {
  let score = 50; // Base score
  
  if (this.phoneVerified) score += 10;
  if (this.telegramVerified) score += 5;
  if (this.successfulReconnections > 0) {
    score += Math.min(this.successfulReconnections * 5, 35);
  }
  
  this.trustScore = Math.min(score, 100);
  this.verifiedReconnector = this.trustScore >= 80;
  
  return this.trustScore;
};

export const WantedProfile = mongoose.model('WantedProfile', wantedProfileSchema);
