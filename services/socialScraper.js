import cron from "node-cron";
import Case from "../modules/cases/Case.js";
import { intelligentExtraction } from "../modules/ai/extractionLogic.js";
import TelegramIntegration from "../modules/integrations/telegramBot.js";
import { browserManager } from "../utils/browserManager.js";
import { logger } from "../utils/logger.js";

async function loadCheerio() {
  const cheerioModule = await import("cheerio");
  return cheerioModule;
}

class SocialScraperService {
  constructor() {
    this.isRunning = false;
    this.schedulerTask = null;
    this.initialRunTimeout = null;
    this.schedulerStarted = false;
    this.browserScrapingEnabled =
      process.env.ENABLE_BROWSER_SCRAPING !== "false"; // Default true

    this.scrapedPosts = new Set();
    this.maxTrackedPosts = 2000; // Reduced from 5000 to save memory
    this.lastSeenIds = {
      telegram: {},
      twitter: {},
    };
    this.lastRunSummary = {
      startedAt: null,
      completedAt: null,
      durationMs: 0,
      casesCreated: 0,
      sources: {},
      errors: [],
      decisions: [],
    };
    this.maxDecisionLogs = 150;
    this.currentRun = {
      phase: "idle",
      startedAt: null,
      activeSource: null,
      processedPosts: 0,
    };
    this.keywords = [
      "missing",
      "lost",
      "disappeared",
      "help find",
      "ጠፍቷል",
      "አጣሁ",
      "ፈልግ",
      "እርዳታ",
      "missing person",
      "last seen",
      "haven't seen",
      "can't find",
      "help me find",
      "looking for",
      "disappearance",
    ];
    this.sources = {
      telegram: [
        "tikvahethiopia",
        "EthioTraffic",
        "ICS_Ethiopia",
        "AddisStandard",
        "EthiopianPressAgency",
        "AddisAbabaPolice",
        "FederalPoliceCommission",
      ],
      twitter: ["EthiopiaMissing", "EthioAlert", "missing persons ethiopia"],
    };
  }

  startScheduler({ runOnStartup = true } = {}) {
    if (this.schedulerStarted) {
      return this.schedulerTask;
    }

    logger.info("🔄 Starting social media scraper scheduler...");

    // Run every hour instead of every 15 minutes to reduce load
    this.schedulerTask = cron.schedule("0 * * * *", async () => {
      logger.info("⏰ Running scheduled scrape...");
      await this.scrapeAllSources();
    });
    this.schedulerStarted = true;

    if (runOnStartup) {
      // Initial run after 10 seconds
      this.initialRunTimeout = setTimeout(() => {
        this.scrapeAllSources().catch((error) => {
          logger.error("Initial scheduled scrape failed:", error.message);
        });
      }, 10000);
    }

    return this.schedulerTask;
  }

  stopScheduler() {
    if (this.schedulerTask) {
      this.schedulerTask.stop();
      this.schedulerTask = null;
    }
    if (this.initialRunTimeout) {
      clearTimeout(this.initialRunTimeout);
      this.initialRunTimeout = null;
    }
    this.schedulerStarted = false;
  }

  getSources() {
    return JSON.parse(JSON.stringify(this.sources));
  }

  updateSources(nextSources = {}) {
    const normalizeList = (value) =>
      Array.isArray(value)
        ? value.map((item) => String(item || "").trim()).filter(Boolean)
        : [];

    this.sources = {
      telegram: normalizeList(nextSources.telegram ?? this.sources.telegram),
      twitter: normalizeList(nextSources.twitter ?? this.sources.twitter),
    };

    return this.getSources();
  }

  async scrapeAllSources() {
    if (this.isRunning) {
      logger.warn("⚠️ Scraper already running, skipping...");
      return [];
    }

    this.isRunning = true;
    this.currentRun = {
      phase: "collecting_posts",
      startedAt: new Date().toISOString(),
      activeSource: null,
      processedPosts: 0,
    };
    const newCases = [];
    const runStart = Date.now();
    const runSummary = {
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMs: 0,
      casesCreated: 0,
      sources: {},
      errors: [],
      decisions: [],
    };

    try {
      logger.info(
        "🔍 Starting automated social media scan for missing persons in Ethiopia...",
      );

      // Run telegram and twitter scrapes in parallel
      const [telegramPosts, twitterPosts] = await Promise.all([
        this.runSourceSafe(
          "telegram",
          () => this.scrapeTelegramChannels(),
          runSummary,
        ),
        this.runSourceSafe("twitter", () => this.scrapeTwitter(), runSummary),
      ]);

      const allPosts = [...telegramPosts, ...twitterPosts];
      this.currentRun.phase = "processing_posts";

      for (const post of allPosts) {
        this.currentRun.activeSource = post.source;
        const caseData = await this.processPost(post, runSummary);
        this.currentRun.processedPosts += 1;
        if (caseData) {
          newCases.push(caseData);
        }
      }

      runSummary.casesCreated = newCases.length;
      this.pruneTrackedPosts();

      // Memory cleanup
      if (global.gc) {
        global.gc();
      }
    } catch (error) {
      logger.error("❌ Scraper failure:", error.message);
      runSummary.errors.push({
        scope: "scrapeAllSources",
        message: error.message,
      });
    } finally {
      runSummary.completedAt = new Date().toISOString();
      runSummary.durationMs = Date.now() - runStart;
      this.lastRunSummary = runSummary;
      this.isRunning = false;
      this.currentRun = {
        phase: "idle",
        startedAt: null,
        activeSource: null,
        processedPosts: 0,
      };
    }

    return newCases;
  }

  async runSourceSafe(sourceName, runner, runSummary) {
    try {
      this.currentRun.activeSource = sourceName;
      const posts = await runner();
      runSummary.sources[sourceName] = { status: "ok", posts: posts.length };
      return posts;
    } catch (error) {
      logger.error(`${sourceName} scraping failed:`, error.message);
      runSummary.sources[sourceName] = { status: "failed", posts: 0 };
      runSummary.errors.push({ source: sourceName, message: error.message });
      return [];
    }
  }

  async scrapeUrl(url) {
    if (!url) {
      throw new Error("URL is required");
    }

    const response = await fetch(url, {
      headers: {
        "User-Agent": "ReuniteBot/1.0",
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch URL: ${response.status}`);
    }

    const html = await response.text();
    const cheerio = await loadCheerio();
    const $ = cheerio.load(html);
    const text = $("body").text().replace(/\s+/g, " ").trim();

    if (!text || !this.isRelevantPost(text)) {
      return null;
    }

    return this.processPost({
      source: "manual_url",
      url,
      text,
      timestamp: new Date().toISOString(),
    });
  }

  async scrapeTelegramChannels() {
    if (!this.browserScrapingEnabled) {
      logger.info("Browser scraping disabled, skipping Telegram channels");
      return [];
    }

    const posts = [];
    const page = await browserManager.createPage();
    if (!page) throw new Error("Could not create browser page");

    try {
      for (const channel of this.sources.telegram) {
        try {
          logger.info(`📱 Scanning Telegram: @${channel}`);

          const url = `https://t.me/s/${channel}`;
          const lastSeenId = this.lastSeenIds.telegram?.[channel];

          await page.goto(url, {
            waitUntil: "networkidle2",
            timeout: 30000,
          });

          const content = await page.content();
          const cheerio = await loadCheerio();
          const $ = cheerio.load(content);

          let newestMessageId = null;

          const messages = $(".tgme_widget_message").toArray();

          for (const element of messages) {
            const messageElement = $(element);

            const text = messageElement
              .find(".tgme_widget_message_text")
              .text()
              .trim();

            if (!text || !this.isRelevantPost(text)) continue;

            const messageId = messageElement
              .attr("data-post")
              ?.split("/")
              .pop();

            if (!messageId) continue;

            if (!newestMessageId) newestMessageId = messageId;

            if (lastSeenId && messageId <= lastSeenId) {
              break;
            }

            const postKey = `telegram_${channel}_${messageId}`;

            if (this.scrapedPosts.has(postKey)) continue;

            this.scrapedPosts.add(postKey);

            posts.push({
              source: "telegram",
              channel,
              url: `https://t.me/${channel}/${messageId}`,
              text,
              messageId,
              timestamp:
                messageElement
                  .find(".tgme_widget_message_date time")
                  .attr("datetime") || new Date().toISOString(),
            });
          }

          // update lastSeen OUTSIDE loop
          if (newestMessageId) {
            this.lastSeenIds.telegram[channel] = newestMessageId;
          }

          // small delay
          await new Promise((r) => setTimeout(r, 2000));

          // clear memory between channels
          await page.goto("about:blank");
        } catch (error) {
          logger.error(`Error scraping @${channel}:`, error.message);
        }
      }
    } finally {
      await page.close();
    }

    return posts;
  }

  async scrapeTwitter() {
    if (!this.browserScrapingEnabled) {
      logger.info("Browser scraping disabled, skipping Twitter");
      return [];
    }

    const posts = [];
    const page = await browserManager.createPage();
    if (!page) return [];

    try {
      for (const query of this.sources.twitter) {
        try {
          const url = `https://nitter.net/search?f=tweets&q=${encodeURIComponent(query)}+missing+ethiopia`;

          await page.goto(url, {
            waitUntil: "domcontentloaded",
            timeout: 30000,
          });

          const content = await page.content();
          const cheerio = await loadCheerio();
          const $ = cheerio.load(content);

          const lastSeen = this.lastSeenIds.twitter?.[query];
          let newestHash = null;

          const tweets = $(".timeline-item").toArray();

          for (const element of tweets) {
            const text = $(element).find(".tweet-content").text().trim();

            if (!text || !this.isRelevantPost(text)) continue;

            const postHash = Buffer.from(text).toString("base64");

            if (!newestHash) newestHash = postHash;

            if (lastSeen && postHash === lastSeen) {
              break;
            }

            const postKey = `twitter_${query}_${postHash}`;

            if (this.scrapedPosts.has(postKey)) continue;

            this.scrapedPosts.add(postKey);

            posts.push({
              source: "twitter",
              query,
              text,
              postHash,
              timestamp: new Date().toISOString(),
            });
          }

          if (newestHash) {
            if (!this.lastSeenIds.twitter) this.lastSeenIds.twitter = {};
            this.lastSeenIds.twitter[query] = newestHash;
          }

          await page.goto("about:blank");

          await new Promise((r) => setTimeout(r, 2000));
        } catch (error) {
          logger.error(`Twitter scraping failed for ${query}:`, error.message);
        }
      }
    } finally {
      await page.close();
    }

    return posts;
  }
  isRelevantPost(text) {
    const lower = text.toLowerCase();

    const strongSignals = [
      "missing person",
      "last seen",
      "disappeared",
      "help find",
      "looking for",
      "አልተገኘም",
      "ጠፍቷል",
      "የጠፋ",
    ];

    const hasStrong = strongSignals.some((s) => lower.includes(s));

    if (!hasStrong) return false;

    // Reject mass events
    const massIndicators = [
      "flood",
      "disaster",
      "hundreds",
      "thousands",
      "war",
      "crisis",
      "report says",
      "crypto",
      "bitcoin",
      "giveaway",
      "forex",
      "betting",
      "invest",
      "found dead",
      "body found",
      "confirmed dead",
      "killed",
      "murdered",
      "died",
      "death",
    ];

    if (massIndicators.some((m) => lower.includes(m))) return false;

    if (text.length > 1000) return false;

    if (text.length < 30) return false;

    return true;
  }

  async processPost(post, runSummary = null) {
    try {
      logger.info(`  🤖 AI Analysis for ${post.source} post...`);
      const extracted = await intelligentExtraction(post.text);

      const confidence = extracted.extractionMetadata?.confidenceScore || 0;
      const qualityScore = extracted.extractionMetadata?.qualityScore || 0;
      const qualityIssues = extracted.extractionMetadata?.qualityIssues || [];
      const languageHints = extracted.extractionMetadata?.languageHints || [];
      if (confidence < 60) {
        this.recordDecision(runSummary, {
          source: post.source,
          url: post.url || null,
          decision: "skipped",
          reasonCode: "low_confidence",
          confidence,
          qualityScore,
          qualityIssues,
          languageHints,
        });
        return null;
      }
      if (!extracted?.name && !extracted?.lastSeenLocation) {
        this.recordDecision(runSummary, {
          source: post.source,
          url: post.url || null,
          decision: "skipped",
          reasonCode: "insufficient_fields",
          confidence,
          qualityScore,
          qualityIssues,
          languageHints,
        });
        return null;
      }

      if (await this.findDuplicateCase(extracted)) {
        this.recordDecision(runSummary, {
          source: post.source,
          url: post.url || null,
          decision: "skipped",
          reasonCode: "duplicate_recent_case",
          confidence,
          qualityScore,
          qualityIssues,
          languageHints,
        });
        return null;
      }

      const caseData = {
        person: {
          name: extracted.name || "Unknown",
          age: extracted.age,
          gender: extracted.gender || "unknown",
          clothing: extracted.clothing || [],
          description: extracted.description || post.text,
          distinguishingFeatures: extracted.distinguishingFeatures || [],
        },
        lastSeen: {
          location: {
            type: "Point",
            coordinates: [38.7469, 9.032],
            address: extracted.lastSeenLocation || "Unknown",
          },
          timestamp: post.timestamp || new Date().toISOString(),
        },
        source: {
          type: post.source,
          url: post.url,
          originalText: post.text,
        },
        aiData: {
          summary: extracted.description,
          confidenceScore: confidence,
          extractionService: extracted.extractionMetadata?.service,
        },
        priority: {
          level: extracted.extractionMetadata?.priorityLevel || "MEDIUM",
          score: extracted.extractionMetadata?.priorityScore || 50,
        },
        status: "pending_verification",
        sourceType: "social_media_auto",
      };

      const newCase = await Case.create(caseData);
      logger.info(`Auto-created Case: ${newCase.caseId}`);
      this.recordDecision(runSummary, {
        source: post.source,
        url: post.url || null,
        decision: "created",
        reasonCode: "passed",
        confidence,
        qualityScore,
        qualityIssues,
        languageHints,
        caseId: newCase.caseId,
      });

      return newCase;
    } catch (error) {
      logger.error("Post processing error:", error.message);
      this.recordDecision(runSummary, {
        source: post.source,
        url: post.url || null,
        decision: "error",
        reasonCode: "processing_exception",
        error: error.message,
      });
      return null;
    }
  }

  recordDecision(runSummary, decision) {
    const entry = {
      timestamp: new Date().toISOString(),
      ...decision,
    };
    if (runSummary) {
      runSummary.decisions = runSummary.decisions || [];
      runSummary.decisions.push(entry);
      if (runSummary.decisions.length > this.maxDecisionLogs) {
        runSummary.decisions = runSummary.decisions.slice(-this.maxDecisionLogs);
      }
    }
  }

  async findDuplicateCase(extracted) {
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    return await Case.findOne({
      createdAt: { $gte: twentyFourHoursAgo },
      "person.name": { $regex: extracted.name, $options: "i" },
    });
  }

  pruneTrackedPosts() {
    if (this.scrapedPosts.size > this.maxTrackedPosts) {
      this.scrapedPosts = new Set(
        Array.from(this.scrapedPosts).slice(-this.maxTrackedPosts),
      );
    }

    // Clear old lastSeenIds periodically to prevent memory buildup
    const now = Date.now();
    if (!this._lastCleanup || now - this._lastCleanup > 24 * 60 * 60 * 1000) {
      // Daily cleanup
      this._lastCleanup = now;
      this.lastSeenIds = {
        telegram: {},
        twitter: {},
      };
      logger.info(
        "🧹 Cleared old scraper tracking data for memory optimization",
      );
    }
  }

  getStats() {
    return {
      isRunning: this.isRunning,
      schedulerStarted: this.schedulerStarted,
      browserScrapingEnabled: this.browserScrapingEnabled,
      trackedCount: this.scrapedPosts.size,
      schedule: "0 * * * *",
      sources: this.sources,
      lastRun: this.lastRunSummary,
      currentRun: this.currentRun,
    };
  }
}

export default new SocialScraperService();
