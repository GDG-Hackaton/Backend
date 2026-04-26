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
  
  
  // Optional message to poster
 messageToPoster: {
    type: String,
    required: true,
    maxlength: 1000,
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
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
});

// Virtual for chatRoom
claimSchema.virtual('chatRoom', {
  ref: 'ChatRoom',
  localField: '_id',
  foreignField: 'claim',
  justOne: true,
});

// Virtual for chatRoomId (alias)
claimSchema.virtual('chatRoomId').get(function() {
  return this.chatRoom?._id || this.chatRoom;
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
  
  return attempts < 10; 
};

claimSchema.statics.getPendingForPoster = async function(posterId) {
  // First find all posts owned by this user
  const WantedPost = mongoose.model('WantedPost');
  const userPostIds = await WantedPost
    .find({ poster: posterId })
    .distinct('_id');
  
  // Only return claims for those posts
  return this.find({
    post: { $in: userPostIds },
    status: 'pending'
  })
    .populate('post', 'memoryText city year category')
    .populate('claimantProfile', 'realName trustScore avatarUrl')
    .sort('-createdAt');
};

export const Claim = mongoose.model('Claim', claimSchema);
