export const messages = {
  success: {
    profile_created: {
      en: 'Profile created successfully',
      am: 'መገለጫ በተሳካ ሁኔታ ተፈጥሯል'
    },
    profile_updated: {
      en: 'Profile updated successfully',
      am: 'መገለጫ በተሳካ ሁኔታ ዘምኗል'
    },
    post_created: {
      en: 'Post created successfully',
      am: 'ልጥፍ በተሳካ ሁኔታ ተፈጥሯል'
    },
    post_updated: {
      en: 'Post updated successfully',
      am: 'ልጥፍ በተሳካ ሁኔታ ዘምኗል'
    },
    post_deleted: {
      en: 'Post deleted successfully',
      am: 'ልጥፍ በተሳካ ሁኔታ ተሰርዟል'
    },
    claim_submitted: {
      en: 'Claim submitted successfully. The poster will review your answers.',
      am: 'ጥያቄ በተሳካ ሁኔታ ቀርቧል። ለጣፊው መልሶችዎን ይገመግማሉ።'
    },
    claim_approved: {
      en: 'Claim approved! Chat is now open.',
      am: 'ጥያቄ ጸድቋል! ቻት አሁን ተከፍቷል።'
    },
    phone_verified: {
      en: 'Phone number verified successfully',
      am: 'ስልክ ቁጥር በተሳካ ሁኔታ ተረጋግጧል'
    },
    reconnection_complete: {
      en: 'Reconnection complete! Share your success story to inspire others.',
      am: 'ዳግም መገናኘት ተጠናቋል! ሌሎችን ለማነሳሳት የስኬት ታሪክዎን ያጋሩ።'
    }
  },
  
  // Error Messages
  error: {
    // Profile Errors
    profile_not_found: {
      en: 'Profile not found',
      am: 'መገለጫ አልተገኘም'
    },
    profile_incomplete: {
      en: 'Please complete your profile first',
      am: 'እባክዎ መጀመሪያ መገለጫዎን ያጠናቅቁ'
    },
    
    // Post Errors
    post_not_found: {
      en: 'Post not found',
      am: 'ልጥፍ አልተገኘም'
    },
    post_expired: {
      en: 'This post has expired',
      am: 'ይህ ልጥፍ ጊዜው አልፎበታል'
    },
    post_already_claimed: {
      en: 'This post has already been claimed',
      am: 'ይህ ልጥፍ አስቀድሞ ተጠይቋል'
    },
    invalid_questions: {
      en: 'Please provide at least 2 secret questions',
      am: 'እባክዎ ቢያንስ 2 ሚስጥራዊ ጥያቄዎችን ያቅርቡ'
    },
    
    // Claim Errors
    claim_not_found: {
      en: 'Claim not found',
      am: 'ጥያቄ አልተገኘም'
    },
    already_claimed: {
      en: 'You have already submitted a claim for this post',
      am: 'ለዚህ ልጥፍ አስቀድመው ጥያቄ አቅርበዋል'
    },
    max_attempts_exceeded: {
      en: 'Maximum claim attempts exceeded',
      am: 'ከፍተኛ የጥያቄ ሙከራዎች አልፈዋል'
    },
    
    // Chat Errors
    chat_not_authorized: {
      en: 'You are not authorized to access this chat',
      am: 'ይህን ቻት ለማግኘት አልተፈቀደልዎትም'
    },
    chat_expired: {
      en: 'This chat has expired',
      am: 'ይህ ቻት ጊዜው አልፎበታል'
    },
    message_not_found: {
      en: 'Message not found',
      am: 'መልእክቱ አልተገኘም'
    },
    unauthorized_delete: {
      en: 'You are not authorized to delete this message',
      am: 'ይህንን መልእክት ለመሰረዝ አልተፈቀደልዎትም'
    },
    
    // Video Call Errors
    video_call_not_available: {
      en: 'Video calling is not available at this time',
      am: 'የቪድዮ ጥሪ በአሁኑ ጊዜ አይገኝም'
    },
    
    // Verification Errors
    phone_already_verified: {
      en: 'Phone number is already verified',
      am: 'ስልክ ቁጥር አስቀድሞ ተረጋግጧል'
    },
    invalid_verification_code: {
      en: 'Invalid verification code',
      am: 'ልክ ያልሆነ የማረጋገጫ ኮድ'
    },
    
    // General Errors
    unauthorized: {
      en: 'Unauthorized access',
      am: 'ያልተፈቀደ መዳረሻ'
    },
    forbidden: {
      en: 'Access forbidden',
      am: 'መድረስ የተከለከለ ነው'
    },
    server_error: {
      en: 'Internal server error',
      am: 'የውስጥ ሰርቨር ስህተት'
    },
    validation_error: {
      en: 'Validation error',
      am: 'የማረጋገጫ ስህተት'
    }
  },
  
  // Validation Messages
  validation: {
    required_field: {
      en: 'This field is required',
      am: 'ይህ መስክ ያስፈልጋል'
    },
    invalid_email: {
      en: 'Invalid email address',
      am: 'ልክ ያልሆነ የኢሜይል አድራሻ'
    },
    invalid_phone: {
      en: 'Invalid phone number',
      am: 'ልክ ያልሆነ ስልክ ቁጥር'
    },
    min_length: {
      en: (min) => `Must be at least ${min} characters`,
      am: (min) => `ቢያንስ ${min} ቁምፊዎች መሆን አለበት`
    },
    max_length: {
      en: (max) => `Must not exceed ${max} characters`,
      am: (max) => `ከ${max} ቁምፊዎች መብለጥ የለበትም`
    },
    invalid_year: {
      en: 'Invalid year',
      am: 'ልክ ያልሆነ ዓመት'
    }
  },
  
  // Email Templates
  email: {
    claim_notification_subject: {
      en: 'Someone claims to know you - Reunite',
      am: 'አንድ ሰው እርስዎን እንደሚያውቅ ተናግሯል - ፈላጊዬ'
    },
    claim_approved_subject: {
      en: 'Your claim was approved! - Reunite',
      am: 'ጥያቄዎ ጸድቋል! - ፈላጊዬ'
    },
    claim_rejected_subject: {
      en: 'Update on your claim - Reunite',
      am: 'በጥያቄዎ ላይ ዝመና - ፈላጊዬ'
    },
    new_message_subject: {
      en: 'New message in your reconnection chat - Reunite',
      am: 'በዳግም መገናኘት ቻትዎ ውስጥ አዲስ መልእክት - ፈላጊዬ'
    }
  }
};

// Helper to get message with language preference
export const getMessage = (category, key, lang = 'en', ...args) => {
  const message = messages[category]?.[key]?.[lang];
  if (typeof message === 'function') {
    return message(...args);
  }
  return message || messages[category]?.[key]?.en || key;
};
