import mongoose from 'mongoose';

const claimSchema = new mongoose.Schema({
  post: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WantedPost',
    required: true,
  },
  
  claimant: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  
  claimantProfile: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WantedProfile',
    required: true,
  },
  
  // Answers provided by claimant
  answers: [{
    questionIndex: {
      type: Number,
      required: true,
    },
    answer: {
      type: String,
      required: true,
    },
  }],
  
  // Optional message to poster
  messageToPoster: {
    type: String,
    maxlength: [500, 'Message cannot exceed 500 characters'],
  },
  
  // For group posts - which person is being claimed
  claimedPersonIndex: {
    type: Number,
  },
  
  // Status
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'withdrawn'],
    default: 'pending',
  },
  
  // Review information
  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
  
  reviewedAt: Date,
  
  rejectionReason: String,
  
  // Attempt tracking
  attemptNumber: {
    type: Number,
    default: 1,
  },
}, {
  timestamps: true,
});

// Compound indexes
claimSchema.index({ post: 1, claimant: 1, attemptNumber: 1 }, { unique: true });
claimSchema.index({ post: 1, status: 1 });
claimSchema.index({ claimant: 1, status: 1 });
claimSchema.index({ createdAt: -1 });

// Check if claimant can submit another attempt
claimSchema.statics.canSubmitClaim = async function(postId, userId) {
  const attempts = await this.countDocuments({
    post: postId,
    claimant: userId,
  });
  
  return attempts < 3; // Max 3 attempts
};

// Get pending claims for a poster
claimSchema.statics.getPendingForPoster = async function(posterId) {
  return this.find()
    .populate({
      path: 'post',
      match: { poster: posterId },
    })
    .populate('claimantProfile', 'realName trustScore')
    .where('status').equals('pending')
    .sort('-createdAt');
};

export const Claim = mongoose.model('Claim', claimSchema);
