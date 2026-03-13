import { Browser, Page } from "puppeteer";
import { browserManager } from "./browser-manager";
import { config } from "./config";
import { log } from "./logger";

export interface PooledPage {
  page: Page;
  lastUsed: number;
  inUse: boolean;
}

export class PagePool {
  private static instance: PagePool;
  private pool: PooledPage[] = [];
  private poolSize: number;
  private isInitialized = false;
  private isShuttingDown = false;

  private constructor() {
    this.poolSize = config.pagePool.size;
  }

  public static getInstance(): PagePool {
    if (!PagePool.instance) {
      PagePool.instance = new PagePool();
    }
    return PagePool.instance;
  }

  private async createPage(browser: Browser): Promise<PooledPage> {
    const page = await browser.newPage();
    await this.setupPage(page);
    log.debug("Created new page for pool");
    return {
      page,
      lastUsed: Date.now(),
      inUse: false,
    };
  }

  private async setupPage(page: Page): Promise<void> {
    await page.setCacheEnabled(true);
  }

  private async resetPage(page: Page): Promise<void> {
    try {
      const browser = await browserManager.getBrowser();
      const client = await page.createCDPSession();
      try {
        await client.send('Network.clearBrowserCookies');
        await client.send('Network.clearBrowserCache');
      } catch {}
      try {
        await client.detach();
      } catch {}

      try {
        await page.evaluate(() => {
          localStorage.clear();
          sessionStorage.clear();
        });
      } catch {}

      await page.close();
      const newPage = await browser.newPage();
      await this.setupPage(newPage);

      const pooledPage = this.pool.find((p) => p.page === page);
      if (pooledPage) {
        pooledPage.page = newPage;
      }
    } catch (error) {
      log.debug("Error resetting page", { error: (error as Error).message });
    }
  }

  public async initialize(): Promise<void> {
    if (this.isInitialized || this.isShuttingDown) return;

    log.info("Initializing page pool", { size: this.poolSize });
    const browser = await browserManager.getBrowser();

    for (let i = 0; i < this.poolSize; i++) {
      try {
        const pooledPage = await this.createPage(browser);
        this.pool.push(pooledPage);
      } catch (error) {
        log.error("Failed to create page during pool initialization", {
          error: (error as Error).message,
        });
      }
    }

    this.isInitialized = true;
    log.info("Page pool initialized", { available: this.pool.length });
  }

  private async waitForAvailablePage(): Promise<PooledPage | null> {
    const maxWaitMs = config.timeout.taskTimeoutMs;
    const startTime = Date.now();

    while (Date.now() - startTime < maxWaitMs) {
      const availablePage = this.pool.find((p) => !p.inUse);
      if (availablePage) {
        return availablePage;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    return null;
  }

  public async acquire(): Promise<Page> {
    if (this.isShuttingDown) {
      throw new Error("Service is shutting down");
    }

    if (!this.isInitialized) {
      await this.initialize();
    }

    let pooledPage: PooledPage | null = this.pool.find((p) => !p.inUse) || null;

    if (!pooledPage) {
      pooledPage = await this.waitForAvailablePage();
    }

    if (!pooledPage) {
      const browser = await browserManager.getBrowser();
      try {
        pooledPage = await this.createPage(browser);
        this.pool.push(pooledPage);
        log.debug("Created additional page on demand");
      } catch (error) {
        throw new Error(`No pages available: ${(error as Error).message}`);
      }
    }

    if (!pooledPage) {
      throw new Error("No pages available in pool");
    }

    pooledPage.inUse = true;
    pooledPage.lastUsed = Date.now();
    log.debug("Acquired page from pool", {
      inUseCount: this.pool.filter((p) => p.inUse).length,
      total: this.pool.length,
    });

    return pooledPage.page;
  }

  public async release(page: Page, destroy = false): Promise<void> {
    const pooledPage = this.pool.find((p) => p.page === page);
    if (!pooledPage) {
      log.debug("Released page not found in pool, closing it");
      try {
        await page.close();
      } catch {}
      return;
    }

    if (destroy) {
      log.debug("Destroying page from pool");
      this.pool = this.pool.filter((p) => p.page !== page);
      try {
        await page.close();
      } catch {}

      if (this.pool.length < this.poolSize && !this.isShuttingDown) {
        try {
          const browser = await browserManager.getBrowser();
          const newPage = await this.createPage(browser);
          this.pool.push(newPage);
        } catch (error) {
          log.error("Failed to replenish pool after page destruction", {
            error: (error as Error).message,
          });
        }
      }
    } else {
      await this.resetPage(page);
      pooledPage.inUse = false;
      log.debug("Released page back to pool", {
        inUseCount: this.pool.filter((p) => p.inUse).length,
        total: this.pool.length,
      });
    }
  }

  public async shutdown(): Promise<void> {
    log.info("Shutting down page pool");
    this.isShuttingDown = true;

    for (const pooledPage of this.pool) {
      try {
        await pooledPage.page.close();
      } catch (error) {
        log.debug("Error closing page during shutdown", {
          error: (error as Error).message,
        });
      }
    }

    this.pool = [];
    this.isInitialized = false;
    log.info("Page pool shutdown complete");
  }

  public getStats(): { inUse: number; total: number } {
    return {
      inUse: this.pool.filter((p) => p.inUse).length,
      total: this.pool.length,
    };
  }
}

export const pagePool = PagePool.getInstance();
