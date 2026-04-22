import mongoose from 'mongoose';

const wantedPostSchema = new mongoose.Schema({
  poster: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  personDetails: {
    personName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    nickname: {
      type: String,
      trim: true,
      maxlength: 50,
    },
    knownAs: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
  },
  
  posterProfile: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WantedProfile',
    required: true,
  },
   channelMessageId: {
    type: Number,
    default: null,
  },
  
  // Memory - Bilingual
  memoryText: {
    en: {
      type: String,
      maxlength: [4000, 'English memory text too long'],
    },
    am: {
      type: String,
      maxlength: [4000, 'Amharic memory text too long'],
    },
  },
  
  // Location - Free text
  city: {
    type: String,
    required: [true, 'City is required'],
    trim: true,
    maxlength: [100, 'City name too long'],
  },
  
  country: {
    type: String,
    trim: true,
    maxlength: [100, 'Country name too long'],
  },
  
  // Time
  year: {
    type: Number,
    required: [true, 'Year is required'],
    min: [1900, 'Year must be after 1900'],
    max: [new Date().getFullYear(), 'Year cannot be in the future'],
  },
  
  timeframe: {
    type: String,
    maxlength: [50, 'Timeframe too long'],
  },
  
  // Category
  category: {
    type: String,
    required: true,
    enum: [
      'childhood_friend',
      'old_neighbor',
      'former_colleague',
      'school_friend',
      'community_member',
      'event_connection',
      'family_connection',
      'other'
    ],
  },
  
  // Secret Questions (answers hashed)
  secretQuestions: [{
    question: {
      en: { type: String, required: true },
      am: { type: String, required: true },
    },
    answerHash: {
      type: String,
      required: true,
    },
    hint: {
      en: { type: String },
      am: { type: String },
    },
  }],
  
  // Group Post Configuration
  isGroupPost: {
    type: Boolean,
    default: false,
  },
  
  maxClaimants: {
    type: Number,
    default: 1,
    min: 1,
    max: 5,
  },
  
  soughtPeople: [{
    name: {
      type: String,
      required: true,
    },
    description: String,
    claimedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    verified: {
      type: Boolean,
      default: false,
    },
  }],
  
  approvedClaimants: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  }],
  
  // Status
  status: {
    type: String,
    enum: ['active', 'claimed', 'reconnected', 'expired'],
    default: 'active',
  },
  
  expiresAt: {
    type: Date,
    default: () => new Date(Date.now() + 90 * 24 * 60 * 60 * 1000), // 90 days
  },
  
  // Success Story
  successStory: {
    shared: {
      type: Boolean,
      default: false,
    },
    title: String,
    story: String,
    likes: {
      type: Number,
      default: 0,
    },
    createdAt: Date,
  },
  
  // Stats
  views: {
    type: Number,
    default: 0,
  },
  
  shareCount: {
    type: Number,
    default: 0,
  },
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
});

// Indexes for search
wantedPostSchema.index({ status: 1, createdAt: -1 });
wantedPostSchema.index({ city: 1, status: 1 });
wantedPostSchema.index({ year: 1 });
wantedPostSchema.index({ category: 1 });
wantedPostSchema.index({ 
  'memoryText.en': 'text', 
  'memoryText.am': 'text',
  city: 'text',
}, {
  weights: {
    'memoryText.en': 10,
    'memoryText.am': 10,
    city: 5,
  },
  name: 'post_text_index',
});

// Virtual for display location
wantedPostSchema.virtual('location').get(function() {
  if (this.country) {
    return `${this.city}, ${this.country}`;
  }
  return this.city;
});

// Virtual for claimed count
wantedPostSchema.virtual('claimedCount').get(function() {
  return this.approvedClaimants?.length || 0;
});

// Virtual for available spots in group post
wantedPostSchema.virtual('availableSpots').get(function() {
  if (!this.isGroupPost) return this.status === 'active' ? 1 : 0;
  return Math.max(0, this.maxClaimants - (this.approvedClaimants?.length || 0));
});

// Check if expired and update status
wantedPostSchema.methods.checkExpiration = async function() {
  if (this.status === 'active' && new Date() > this.expiresAt) {
    this.status = 'expired';
    await this.save();
    return true;
  }
  return false;
};

// Increment view count
wantedPostSchema.methods.incrementView = async function() {
  this.views += 1;
  await this.save();
};

export const WantedPost = mongoose.model('WantedPost', wantedPostSchema);
