import puppeteer, { Browser, LaunchOptions } from "puppeteer";
import { config } from "./config";
import { log } from "./logger";

export class BrowserManager {
  private static instance: BrowserManager;
  private browser: Browser | null = null;
  private isInitializing = false;
  private isShuttingDown = false;
  private launchOptions: LaunchOptions;
  private maxRetries: number;
  private retryDelayMs: number;

  private constructor() {
    this.launchOptions = config.browser.launchOptions;
    this.maxRetries = config.browser.maxRetries;
    this.retryDelayMs = config.browser.retryDelayMs;
  }

  public static getInstance(): BrowserManager {
    if (!BrowserManager.instance) {
      BrowserManager.instance = new BrowserManager();
    }
    return BrowserManager.instance;
  }

  private async delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private setupBrowserEvents(browser: Browser): void {
    browser.on("disconnected", async () => {
      if (!this.isShuttingDown) {
        log.warn("Browser disconnected unexpectedly, attempting to restart");
        this.browser = null;
        await this.initialize();
      }
    });

    const browserProcess = browser.process();
    if (browserProcess) {
      browserProcess.on("exit", (code, signal) => {
        if (!this.isShuttingDown) {
          log.warn("Browser process exited unexpectedly", { code, signal });
        }
      });
    }
  }

  public async initialize(): Promise<void> {
    if (this.isShuttingDown) {
      throw new Error("Cannot initialize browser while shutting down");
    }

    if (this.browser) {
      return;
    }

    if (this.isInitializing) {
      while (this.isInitializing) {
        await this.delay(100);
      }
      return;
    }

    this.isInitializing = true;
    let lastError: Error | undefined;

    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        log.info("Launching browser", { attempt, launchOptions: this.launchOptions });
        this.browser = await puppeteer.launch(this.launchOptions);
        this.setupBrowserEvents(this.browser);
        log.info("Browser launched successfully", {
          wsEndpoint: this.browser.wsEndpoint(),
        });
        return;
      } catch (error) {
        lastError = error as Error;
        log.error("Failed to launch browser", {
          attempt,
          error: lastError.message,
        });
        if (attempt < this.maxRetries) {
          await this.delay(this.retryDelayMs);
        }
      }
    }

    this.isInitializing = false;
    throw new Error(
      `Failed to launch browser after ${this.maxRetries} attempts: ${lastError?.message}`
    );
  }

  public async getBrowser(): Promise<Browser> {
    if (this.isShuttingDown) {
      throw new Error("Service is shutting down");
    }

    if (!this.browser) {
      await this.initialize();
    }

    if (!this.browser) {
      throw new Error("Browser not available");
    }

    return this.browser;
  }

  public async shutdown(): Promise<void> {
    log.info("Shutting down browser manager");
    this.isShuttingDown = true;

    if (this.browser) {
      try {
        log.info("Closing browser");
        await this.browser.close();
        log.info("Browser closed successfully");
      } catch (error) {
        log.error("Error closing browser", { error: (error as Error).message });
      }
      this.browser = null;
    }
  }

  public getIsShuttingDown(): boolean {
    return this.isShuttingDown;
  }

  public async restart(): Promise<void> {
    log.info("Restarting browser");
    if (this.browser) {
      try {
        await this.browser.close();
      } catch (error) {
        log.error("Error closing browser during restart", {
          error: (error as Error).message,
        });
      }
      this.browser = null;
    }
    await this.initialize();
  }
}

export const browserManager = BrowserManager.getInstance();
