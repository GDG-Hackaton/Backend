import { logger } from '../utils/logger.js';

async function loadPuppeteer() {
  const module = await import('puppeteer-core');
  return module.default;
}

class BrowserManager {
  constructor() {
    this.browser = null;
    this.isInitializing = false;
  }

  async getBrowser() {
    if (this.browser) {
      try {
        await this.browser.version();
        return this.browser;
      } catch (e) {
        logger.warn("Browser instance lost, recreating...");
        this.browser = null;
      }
    }

    if (this.isInitializing) {
      while (this.isInitializing) {
        await new Promise(r => setTimeout(r, 100));
      }
      return this.browser;
    }

    this.isInitializing = true;
    try {
      const puppeteer = await loadPuppeteer();
      // Try to find local chrome/chromium if path not provided
      const executablePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'; 
      
      this.browser = await puppeteer.launch({
        executablePath,
        headless: 'new',
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-accelerated-2d-canvas',
          '--disable-gpu',
          '--window-size=1920,1080'
        ]
      });
      logger.info("Puppeteer browser launched successfully");
    } catch (error) {
      logger.error("Failed to launch Puppeteer:", error.message);
      this.browser = null;
    } finally {
      this.isInitializing = false;
    }

    return this.browser;
  }

  async closeBrowser() {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }

  async createPage() {
    const browser = await this.getBrowser();
    if (!browser) return null;
    
    const page = await browser.newPage();
    // Block images, css, fonts to save memory/bandwidth
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const type = req.resourceType();
      if (['image', 'stylesheet', 'font', 'media'].includes(type)) {
        req.abort();
      } else {
        req.continue();
      }
    });

    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
    
    return page;
  }
}

export const browserManager = new BrowserManager();
