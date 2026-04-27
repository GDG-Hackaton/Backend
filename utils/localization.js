class LocalizationService {
  constructor() {
    this.currentLocale = "en";
    this.locales = {
      en: {
        // English translations
        welcome: {
          title: "🌟 WELCOME TO REUNITE AI",
          subtitle: "🤖 Advanced AI-Powered Missing Persons Platform",
          privacy:
            "Your privacy is protected • GDPR Compliant • Real-time AI Support",
          quick_start: "🚀 QUICK START",
          report_missing: "🚨 Report Missing - AI analyzes photos & text",
          search_cases: "🔍 Search Cases - Advanced filters & AI matching",
          volunteer: "🤝 Volunteer - Join our hero network",
          ai_assistant: "🤖 AI Assistant - Real-time intelligent help",
          nearby_cases: "📍 Nearby Cases - Location-based alerts",
          privacy_security: "🛡️ PRIVACY & SECURITY",
          encryption: "🔒 End-to-end encryption",
          ai_processing: "🤖 AI processes data anonymously",
          web_features: "📱 Full website features available",
          notifications: "⚡ Real-time notifications",
          choose_action: "Choose an action below or type /help",
        },
        commands: {
          start: "/start - Launch dashboard",
          report: "/report - AI-powered case creation",
          cases: "/cases - Browse active cases",
          search: "/search - Advanced case search",
          volunteer: "/volunteer - Join volunteer network",
          ai: "/ai - Start AI conversation",
          end: "/end - End AI conversation",
          help: "/help - Command center",
          stats: "/stats - View statistics",
          nearby: "/nearby - Cases in your area",
          settings: "/settings - Configure preferences",
          privacy: "/privacy - Privacy policy",
          terms: "/terms - Terms of service",
          chatid: "/chatid - Get chat identifier",
        },
        case: {
          missing_person: "MISSING PERSON ALERT",
          name: "Name",
          age: "Age",
          last_seen: "Last Seen",
          clothing: "Clothing",
          description: "Description",
          case_id: "Case ID",
          reported: "Reported",
          priority: "Priority",
          status: "Status",
          view_details: "🔍 View Details",
          volunteer: "🤝 Volunteer",
          location: "📍 Location",
          stats: "📊 Stats",
          directions: "📍 Directions",
          share_responsibly: "Please share this information responsibly",
        },
        ai: {
          assistant_activated: "🤖 AI ASSISTANT ACTIVATED",
          hello:
            "Hello! I'm your intelligent assistant for missing persons cases.",
          can_help: "💡 I can help you:",
          create_case: "🚨 Create detailed case reports",
          search_cases: "🔍 Search for similar cases",
          analyze_photos: "📸 Analyze photos and descriptions",
          provide_strategies: "🛠️ Provide search strategies",
          answer_questions: "❓ Answer questions about cases",
          conversation_active:
            "Conversation active for 30 minutes • Type /end to finish",
          photo_received: "📸 Photo received! Processing with AI...",
          photo_analyzed: "✅ Photo analyzed successfully!",
          information_extracted: "✅ Information extracted successfully!",
          current_information: "📋 Current Information:",
          continue: "✅ Continue",
          add_more: "➕ Add More",
          cancel: "❌ Cancel",
          case_created: "✅ Case Created Successfully!",
          broadcasting: "Broadcasting to all volunteers...",
          no_cases_found: "❌ No cases found matching your criteria.",
          found_cases: "🎯 Found {count} matching cases:",
          conversation_ended:
            "✅ AI conversation ended. Type /ai anytime to start a new conversation!",
          failed: "❌ Failed to process request.",
        },
        volunteer: {
          registration: "🤝 VOLUNTEER REGISTRATION",
          join_team: "🌟 Join our network of heroes!",
          help_reunite:
            "Help reunite families by volunteering your time and skills",
          personal_info: "📝 PERSONAL INFORMATION",
          skills_experience: "🛠️ SKILLS & AVAILABILITY",
          registration_complete: "✅ REGISTRATION COMPLETE",
          welcome_team: "Welcome to the team, {name}!",
          skills: "🛠️ Your Skills: {skills}",
          location: "📍 Location: {location}",
          receive_notifications:
            "You'll receive notifications about cases in your area",
        },
        search: {
          advanced_search: "🔍 ADVANCED CASE SEARCH",
          find_cases: "Find specific cases using our AI-powered search",
          search_by: "📝 Search by:",
          person_name: "• Person's name",
          location: "• Location",
          age_range: "• Age range",
          description: "• Physical description",
          date_range: "• Date range",
          type_query: "Type your search query or use filters:",
          by_location: "📍 By Location",
          by_name: "👤 By Name",
          by_date: "📅 By Date",
        },
        settings: {
          user_settings: "⚙️ USER SETTINGS",
          customize_experience: "Customize your experience",
          profile: "👤 Profile: {status}",
          phone: "📱 Phone: {status}",
          location: "📍 Location: {status}",
          notifications: "🔔 Notifications: {status}",
          edit_profile: "👤 Edit Profile",
          update_phone: "📱 Update Phone",
          set_location: "📍 Set Location",
          toggle_notifications: "🔔 Notifications",
          privacy: "🔒 Privacy",
        },
        privacy: {
          policy: "🔒 REUNITE AI - PRIVACY POLICY",
          data_protection: "🛡️ DATA PROTECTION",
          commitment:
            "We are committed to protecting your privacy and complying with GDPR and international privacy standards.",
          what_we_collect: "📊 What We Collect:",
          telegram_id: "• Telegram user ID (anonymized)",
          chat_messages: "• Chat messages (for case reporting)",
          location_data: "• Location data (when shared)",
          photos: "• Photos (processed anonymously)",
          voice_messages: "• Voice messages (transcribed securely)",
          ai_processing: "🤖 AI Processing:",
          anonymous_analysis: "• All AI analysis is anonymous",
          facial_not_stored: "• Facial recognition data is not stored",
          personal_encrypted: "• Personal data is encrypted",
          secure_environments: "• Processing happens in secure environments",
          location_handling: "📍 Location Data:",
          case_matching: "• Used only for case matching",
          never_shared: "• Never shared with third parties",
          stored_encrypted: "• Stored encrypted for 2 years max",
          deleted_on_request: "• Can be deleted on request",
          photo_handling: "🖼️ Photo Handling:",
          processed_for_info: "• Photos are processed for case information",
          originals_not_stored: "• Original files are not permanently stored",
          features_extracted: "• AI extracts features anonymously",
          images_deleted: "• Images deleted after processing",
          security_measures: "🔐 Security Measures:",
          end_to_end: "• End-to-end encryption",
          regular_audits: "• Regular security audits",
          minimization: "• Data minimization principles",
          secure_deletion: "• Secure deletion procedures",
          your_rights: "📋 YOUR RIGHTS",
          access: "✅ Access: Request copy of your data",
          rectification: "✅ Rectification: Correct inaccurate data",
          erasure: '✅ Erasure: Delete your data ("right to be forgotten")',
          portability: "✅ Portability: Export your data",
          objection: "✅ Objection: Stop processing your data",
          contact_officer: "📧 Contact Privacy Officer",
        },
        terms: {
          service: "📜 REUNITE AI - TERMS OF SERVICE",
          agreement: "🤝 AGREEMENT",
          agreement_text:
            "By using Reunite AI, you agree to help reunite families while respecting privacy and legal standards.",
          service_purpose: "📋 Service Purpose:",
          purpose_list:
            "Reunite AI helps locate missing persons through:\n• Case reporting and management\n• Volunteer coordination\n• AI-powered search assistance\n• Community broadcasting",
          responsibilities: "🚨 User Responsibilities:",
          responsibilities_list:
            "• Provide accurate information only\n• Respect privacy of all individuals\n• Use service for legitimate purposes\n• Report cases responsibly\n• Follow local laws and regulations",
          ai_usage: "🤖 AI Usage:",
          ai_list:
            "• AI assists in case analysis\n• AI suggestions are not guarantees\n• Human judgment always prevails\n• AI processing is for search purposes only",
          location_services: "📍 Location Services:",
          location_list:
            "• Location data improves search effectiveness\n• Sharing location is voluntary\n• Location data is protected\n• Can be disabled anytime",
          legal_compliance: "⚖️ LEGAL COMPLIANCE",
          international_law: "🇺🇳 International Law:",
          international_list:
            "• Complies with UN guidelines\n• Respects human rights\n• Follows data protection laws",
          local_laws: "🏛️ Local Laws:",
          local_list:
            "• Users must comply with local laws\n• Service available in authorized regions\n• Legal cooperation when required",
          liability: "🛡️ LIABILITY LIMITATIONS",
          liability_text:
            "Reunite AI is a search assistance platform. We do our best but cannot guarantee outcomes.",
          notices: "⚠️ Important Notices:",
          notices_list:
            '• Service provided "as is"\n• No guaranteed results\n• Users assume certain risks\n• Professional help recommended for serious cases',
          emergency_notice:
            "For emergency situations, contact local authorities first",
        },
        common: {
          yes: "Yes",
          no: "No",
          cancel: "Cancel",
          confirm: "Confirm",
          back: "Back",
          next: "Next",
          save: "Save",
          delete: "Delete",
          edit: "Edit",
          close: "Close",
          loading: "Loading...",
          error: "Error",
          success: "Success",
          warning: "Warning",
          info: "Information",
          unknown: "Unknown",
          none: "None",
          all: "All",
          active: "Active",
          inactive: "Inactive",
          enabled: "Enabled",
          disabled: "Disabled",
          set: "Set",
          not_set: "Not set",
          on: "On",
          off: "Off",
          high: "High",
          medium: "Medium",
          low: "Low",
          minimal: "Minimal",
        },
      },
      am: {
        // Amharic translations
        welcome: {
          title: "🌟 እንኳን ደህና መጡ ወደ REUNITE AI",
          subtitle: "🤖 የላቀ AI ምጣኔ ያለው የጠፋ ሰዎች መፈለጊያ መርሃ ግብር",
          privacy: "የእርሶ ምስጢር ተጠብቋል • GDPR ተለመደ • በተያዘናዊ ጊዜ AI ድጋፍ",
          quick_start: "🚀 ፈጣን ጅምር",
          report_missing: "🚨 ጠፋ ሰው ሪፖርት - AI ፎቶዎችን እና ጽሁፎችን ያስተናግዳል",
          search_cases: "🔍 ጉዳዮችን ፈልግ - የላቀ ማጣሪያዎች እና AI ማያያዣ",
          volunteer: "🤝 በቅበል ተሳትፍ - የተቃዋሚ አውታር ተቀላቀል",
          ai_assistant: "🤖 AI ረዳት - በተያዘናዊ ጊዜ ብልህ ድጋፍ",
          nearby_cases: "📍 አጠገባዊ ጉዳዮች - ቦታ ላይ የተመሰረተ ማንቂያዎች",
          privacy_security: "🛡️ ምስጢር እና ደህንነት",
          encryption: "🔒 ከጫፍ እስከ ጫፍ ምያዣ",
          ai_processing: "🤖 AI ያልተለመደ ያስተናግዳል",
          web_features: "📱 የመስመር ላይ ምስጢር ባህሪያት ሁሉ ይገኛሉ",
          notifications: "⚡ በተያዘናዊ ጊዜ ማንቂያዎች",
          choose_action: "ከታች ተግባር ይምረጡ ወይም /help ይተይቡ",
        },
        // Add more Amharic translations...
      },
      om: {
        // Afan Oromo translations
        welcome: {
          title: "🌟 BAGA GAMMAAN DHUFTE REUNITE AI",
          subtitle: "🤖 AI fooyya'aa nama dhokatee barbaachisaa",
          privacy:
            "Dhoksina kee eegama • GDPR compliant • AI gargaarsa yeroo dhiyo",
          quick_start: "🚀 KA'UMSA CEHURUMA",
          report_missing:
            "🚨 DHUKUBA DHUKUBE - AI suuraa fi barreeffama ilaala",
          search_cases:
            "🔍 WAA'EE BARBAADU - Gita bittaa fooyya'aa fi AI walbira",
          volunteer: "🤝 TOLA'OOMU - Mana walaba ta'aa dabalamu",
          ai_assistant: "🤖 AI GARGARSAA - Gargaarsa sammuu yeroo dhiyo",
          nearby_cases:
            "📍 WAA'EE IDDOO DHUFE - Beeksisa iddoo irratti hundaa'e",
          privacy_security: "🛡️ DHUKSINA FI NAGEENYA",
          encryption: "🔒 Irraa xumuraatti suukaneessuu",
          ai_processing: "🤖 AI daataa hin beekamne ilaala",
          web_features: "📱 Maloota websaayitii mara argachuu dandeessa",
          notifications: "⚡ Beeksisa yeroo dhiyo",
          choose_action: "Gama gadii irraa filadhu ykn /help barreessi",
        },
        // Add more Afan Oromo translations...
      },
    };
  }

  setLocale(locale) {
    if (this.locales[locale]) {
      this.currentLocale = locale;
      return true;
    }
    return false;
  }

  getLocale() {
    return this.currentLocale;
  }

  t(key, params = {}) {
    const keys = key.split(".");
    let value = this.locales[this.currentLocale];

    for (const k of keys) {
      value = value?.[k];
    }

    if (!value) {
      // Fallback to English
      value = this.locales.en;
      for (const k of keys) {
        value = value?.[k];
      }
    }

    if (!value) {
      return key; // Return key if translation not found
    }

    // Replace parameters
    if (typeof value === "string") {
      return value.replace(
        /{(\w+)}/g,
        (match, param) => params[param] || match,
      );
    }

    return value;
  }

  getAvailableLocales() {
    return Object.keys(this.locales);
  }

  detectLanguage(text) {
    // Simple language detection based on characters
    const hasAmharic = /[\u1200-\u137F]/.test(text);
    const hasLatin = /[a-zA-Z]/.test(text);

    if (hasAmharic && !hasLatin) return "am";
    if (hasLatin) return "en";

    // Default to English for mixed or unknown
    return "en";
  }

  formatDate(date, options = {}) {
    const localeMap = {
      en: "en-US",
      am: "am-ET",
      om: "om-ET",
    };

    return new Date(date).toLocaleDateString(
      localeMap[this.currentLocale] || "en-US",
      options,
    );
  }

  formatTime(date, options = {}) {
    const localeMap = {
      en: "en-US",
      am: "am-ET",
      om: "om-ET",
    };

    return new Date(date).toLocaleTimeString(
      localeMap[this.currentLocale] || "en-US",
      options,
    );
  }

  formatNumber(number, options = {}) {
    const localeMap = {
      en: "en-US",
      am: "am-ET",
      om: "om-ET",
    };

    return new Intl.NumberFormat(
      localeMap[this.currentLocale] || "en-US",
      options,
    ).format(number);
  }
}

export default new LocalizationService();
