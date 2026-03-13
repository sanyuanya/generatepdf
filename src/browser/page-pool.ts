import { Page } from 'puppeteer';
import { browserManager } from './manager';
import { config } from '../config';
import { createLogger } from '../logger';

const logger = createLogger('page-pool');

interface PooledPage {
  page: Page;
  inUse: boolean;
  createdAt: Date;
  useCount: number;
}

interface QueuedTask<T> {
  id: string;
  execute: (page: Page) => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
}

export class PagePool {
  private pages: PooledPage[] = [];
  private queue: QueuedTask<unknown>[] = [];
  private activeCount = 0;
  private isShuttingDown = false;
  private taskIdCounter = 0;

  async initialize(): Promise<void> {
    logger.info('Initializing page pool', { poolSize: config.browser.poolSize });
    
    await browserManager.initialize();
    
    for (let i = 0; i < config.browser.poolSize; i++) {
      try {
        await this.addPage();
      } catch (error) {
        logger.error(`Failed to create page ${i + 1}`, error);
      }
    }
    
    logger.info('Page pool initialized', { 
      poolSize: config.browser.poolSize, 
      actualSize: this.pages.length 
    });
  }

  private async addPage(): Promise<void> {
    const browser = browserManager.getBrowser();
    const page = await browser.newPage();
    
    await page.setViewport({ width: 1920, height: 1080 });
    
    page.on('error', (err) => {
      logger.error('Page error', err);
      this.removePage(page);
    });
    
    page.on('pageerror', (err) => {
      logger.warn('Page JavaScript error', { error: err.message });
    });

    this.pages.push({
      page,
      inUse: false,
      createdAt: new Date(),
      useCount: 0,
    });
    
    logger.debug('New page added to pool');
  }

  private removePage(page: Page): void {
    const index = this.pages.findIndex(p => p.page === page);
    if (index !== -1) {
      const pooledPage = this.pages[index];
      this.pages.splice(index, 1);
      
      try {
        pooledPage.page.removeAllListeners();
        pooledPage.page.close().catch(err => {
          logger.error('Error closing page', err);
        });
      } catch (e) {
        logger.error('Error removing page', e);
      }
      
      logger.debug('Page removed from pool');
      
      if (!this.isShuttingDown && this.pages.length < config.browser.poolSize) {
        this.addPage().catch(err => {
          logger.error('Failed to replace removed page', err);
        });
      }
    }
  }

  async execute<T>(task: (page: Page) => Promise<T>, timeoutMs?: number): Promise<T> {
    if (this.isShuttingDown) {
      throw new Error('Page pool is shutting down');
    }

    const effectiveTimeout = timeoutMs || config.browser.pdfTimeoutMs;
    
    return new Promise((resolve, reject) => {
      this.taskIdCounter++;
      const taskId = `task-${this.taskIdCounter}`;
      
      const timeout = setTimeout(() => {
        const queueIndex = this.queue.findIndex(t => t.id === taskId);
        if (queueIndex !== -1) {
          this.queue.splice(queueIndex, 1);
          logger.warn('Task timed out in queue', { taskId });
          reject(new Error('Task timed out waiting for available page'));
        }
      }, effectiveTimeout);

      const queuedTask: QueuedTask<T> = {
        id: taskId,
        execute: task,
        resolve,
        reject,
        timeout,
      };

      if (this.queue.length >= config.browser.maxQueueSize) {
        clearTimeout(timeout);
        logger.warn('Queue full, rejecting task', { 
          queueSize: this.queue.length,
          maxQueueSize: config.browser.maxQueueSize 
        });
        reject(new Error(`Server is busy. Queue limit (${config.browser.maxQueueSize}) reached.`));
        return;
      }

      logger.debug('Task queued', { 
        taskId, 
        queuePosition: this.queue.length,
        activeCount: this.activeCount 
      });
      
      this.queue.push(queuedTask as QueuedTask<unknown>);
      this.processQueue();
    });
  }

  private async processQueue(): Promise<void> {
    if (this.isShuttingDown) return;
    if (this.queue.length === 0) return;
    if (this.activeCount >= config.browser.maxConcurrency) {
      logger.debug('Max concurrency reached, waiting', { 
        activeCount: this.activeCount,
        maxConcurrency: config.browser.maxConcurrency 
      });
      return;
    }

    const availablePage = this.pages.find(p => !p.inUse);
    if (!availablePage) {
      const healthyPages = this.pages.filter(p => !p.page.isClosed());
      if (healthyPages.length < config.browser.poolSize) {
        logger.info('No available pages, creating new one');
        try {
          await this.addPage();
          this.processQueue();
        } catch (error) {
          logger.error('Failed to create new page for queue', error);
        }
      }
      return;
    }

    const queuedTask = this.queue.shift();
    if (!queuedTask) return;

    clearTimeout(queuedTask.timeout);
    
    availablePage.inUse = true;
    availablePage.useCount++;
    this.activeCount++;
    
    logger.debug('Task started', { 
      taskId: queuedTask.id,
      activeCount: this.activeCount,
      remainingQueue: this.queue.length 
    });

    try {
      const result = await queuedTask.execute(availablePage.page);
      queuedTask.resolve(result);
    } catch (error) {
      logger.error('Task execution failed', error, { taskId: queuedTask.id });
      
      if (error instanceof Error && 
          (error.message.includes('Target closed') || 
           error.message.includes('Session closed') ||
           error.message.includes('Protocol error'))) {
        this.removePage(availablePage.page);
      }
      
      queuedTask.reject(error instanceof Error ? error : new Error(String(error)));
    } finally {
      this.activeCount--;
      
      try {
        await this.resetPage(availablePage.page);
        availablePage.inUse = false;
        logger.debug('Task completed, page returned to pool', { taskId: queuedTask.id });
      } catch (resetError) {
        logger.error('Failed to reset page, removing', resetError);
        this.removePage(availablePage.page);
      }
      
      // Process next task asynchronously
      Promise.resolve().then(() => this.processQueue());
    }
  }

  private async resetPage(page: Page): Promise<void> {
    try {
      const currentUrl = page.url();
      if (currentUrl && currentUrl !== 'about:blank') {
        await page.goto('about:blank', { timeout: 5000 });
      }
      
      await page.evaluate(() => {
        localStorage.clear();
        sessionStorage.clear();
      });
      
      const cookies = await page.cookies();
      if (cookies.length > 0) {
        await page.deleteCookie(...cookies);
      }
    } catch (error) {
      const errorInfo = error instanceof Error ? { errorName: error.name, errorMessage: error.message } : { error: String(error) };
      logger.warn('Page reset encountered issues', errorInfo);
      throw error;
    }
  }

  getStats(): { poolSize: number; available: number; active: number; queueLength: number } {
    return {
      poolSize: this.pages.length,
      available: this.pages.filter(p => !p.inUse).length,
      active: this.activeCount,
      queueLength: this.queue.length,
    };
  }

  async shutdown(): Promise<void> {
    logger.info('Page pool shutdown requested');
    this.isShuttingDown = true;

    for (const task of this.queue) {
      clearTimeout(task.timeout);
      task.reject(new Error('Server is shutting down'));
    }
    this.queue = [];

    const closePromises = this.pages.map(async (pooledPage) => {
      try {
        if (!pooledPage.page.isClosed()) {
          await pooledPage.page.close();
        }
      } catch (e) {
        logger.error('Error closing page during shutdown', e);
      }
    });

    await Promise.all(closePromises);
    this.pages = [];
    
    logger.info('Page pool shutdown complete');
  }
}

export const pagePool = new PagePool();
