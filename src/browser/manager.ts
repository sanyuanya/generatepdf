import puppeteer, { Browser, LaunchOptions } from 'puppeteer';
import { config } from '../config';
import { createLogger } from '../logger';

const logger = createLogger('browser-manager');

export class BrowserManager {
  private static instance: BrowserManager;
  private browser: Browser | null = null;
  private isInitializing = false;
  private initPromise: Promise<void> | null = null;
  private shutdownRequested = false;

  private constructor() {}

  static getInstance(): BrowserManager {
    if (!BrowserManager.instance) {
      BrowserManager.instance = new BrowserManager();
    }
    return BrowserManager.instance;
  }

  async initialize(): Promise<void> {
    if (this.browser?.connected) {
      logger.debug('Browser already initialized');
      return;
    }

    if (this.isInitializing && this.initPromise) {
      logger.debug('Waiting for existing initialization');
      return this.initPromise;
    }

    this.isInitializing = true;
    this.initPromise = this.doInitialize();

    try {
      await this.initPromise;
    } finally {
      this.isInitializing = false;
    }
  }

  private async doInitialize(): Promise<void> {
    if (this.shutdownRequested) {
      throw new Error('Cannot initialize browser: shutdown has been requested');
    }

    logger.info('Starting browser initialization');

    const launchOptions: LaunchOptions = {
      headless: config.browser.headless,
      args: [
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        ...config.browser.args,
      ],
    };

    if (config.browser.enableNoSandbox) {
      launchOptions.args?.push('--no-sandbox', '--disable-setuid-sandbox');
    }

    if (config.browser.enableDangerousArgs) {
      logger.warn('Adding dangerous browser arguments');
      launchOptions.args?.push(
        '--disable-web-security',
        '--ignore-certificate-errors',
        '--allow-insecure-localhost'
      );
    }

    try {
      this.browser = await puppeteer.launch(launchOptions);
      logger.info('Browser initialized successfully');

      this.browser.on('disconnected', () => {
        logger.warn('Browser disconnected unexpectedly');
        this.browser = null;
        if (!this.shutdownRequested) {
          this.scheduleReconnect();
        }
      });

      this.browser.on('targetcreated', (target) => {
        logger.debug('New target created', { type: target.type(), url: target.url() });
      });

      this.browser.on('targetdestroyed', (target) => {
        logger.debug('Target destroyed', { type: target.type(), url: target.url() });
      });

    } catch (error) {
      logger.error('Failed to initialize browser', error);
      throw error;
    }
  }

  private scheduleReconnect(): void {
    if (this.shutdownRequested) {
      return;
    }

    logger.info('Scheduling browser reconnect in 5 seconds');
    setTimeout(() => {
      if (!this.shutdownRequested) {
        this.initialize().catch(err => {
          logger.error('Browser reconnect failed', err);
        });
      }
    }, 5000);
  }

  getBrowser(): Browser {
    if (!this.browser || !this.browser.connected) {
      throw new Error('Browser not initialized or disconnected');
    }
    return this.browser;
  }

  isHealthy(): boolean {
    return this.browser !== null && this.browser.connected;
  }

  async shutdown(): Promise<void> {
    logger.info('Browser shutdown requested');
    this.shutdownRequested = true;

    if (this.browser) {
      try {
        if (this.browser.connected) {
          logger.info('Closing browser');
          await this.browser.close();
          logger.info('Browser closed successfully');
        }
      } catch (error) {
        logger.error('Error during browser shutdown', error);
      } finally {
        this.browser = null;
      }
    }
  }
}

export const browserManager = BrowserManager.getInstance();
