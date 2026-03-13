import { Page, WaitForOptions } from 'puppeteer';
import { config } from '../config';
import { createLogger } from '../logger';
import { pagePool } from '../browser/page-pool';

const logger = createLogger('pdf-service');

export interface PDFOptions {
  url: string;
  format?: string;
  scale?: number;
  printBackground?: boolean;
  margin?: {
    top?: string;
    left?: string;
    right?: string;
    bottom?: string;
  };
  waitUntil?: 'load' | 'domcontentloaded' | 'networkidle0' | 'networkidle2';
  timeout?: number;
}

export interface PDFResult {
  success: boolean;
  data?: string;
  error?: string;
  errorCode?: string;
}

interface PageGotoResult {
  success: boolean;
  error?: string;
}

export class PDFService {
  async generatePDF(options: PDFOptions): Promise<PDFResult> {
    const startTime = Date.now();
    
    logger.info('PDF generation requested', { 
      url: options.url,
      format: options.format || config.pdf.format 
    });

    try {
      const result = await pagePool.execute(async (page) => {
        return this.generatePDFWithPage(page, options);
      });

      const duration = Date.now() - startTime;
      logger.info('PDF generation completed', { 
        url: options.url, 
        durationMs: duration,
        success: result.success 
      });

      return result;
    } catch (error) {
      const duration = Date.now() - startTime;
      const errorMessage = error instanceof Error ? error.message : String(error);
      
      logger.error('PDF generation failed', error, { 
        url: options.url, 
        durationMs: duration 
      });

      return {
        success: false,
        error: errorMessage,
        errorCode: this.classifyError(error),
      };
    }
  }

  private async generatePDFWithPage(page: Page, options: PDFOptions): Promise<PDFResult> {
    const gotoResult = await this.navigateWithRetry(page, options);
    
    if (!gotoResult.success) {
      return {
        success: false,
        error: gotoResult.error,
        errorCode: 'NAVIGATION_FAILED',
      };
    }

    try {
      const pdfBuffer = await this.generatePDFWithTimeout(page, options);
      const base64Data = Buffer.from(pdfBuffer).toString('base64');

      return {
        success: true,
        data: base64Data,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return {
        success: false,
        error: `PDF generation failed: ${errorMessage}`,
        errorCode: 'PDF_GENERATION_FAILED',
      };
    }
  }

  private async navigateWithRetry(
    page: Page, 
    options: PDFOptions
  ): Promise<PageGotoResult> {
    const url = options.url;
    const timeout = options.timeout || config.browser.pageGotoTimeoutMs;
    const maxRetries = config.browser.retryAttempts;

    const waitUntilOptions: WaitForOptions['waitUntil'][] = [
      'domcontentloaded',
      'load', 
      'networkidle2',
    ];

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const waitUntil = waitUntilOptions[Math.min(attempt, waitUntilOptions.length - 1)];
      
      logger.debug('Navigation attempt', { 
        attempt: attempt + 1, 
        maxRetries: maxRetries + 1,
        waitUntil,
        url 
      });

      try {
        await page.goto(url, {
          waitUntil,
          timeout,
        });

        logger.debug('Navigation successful', { 
          attempt: attempt + 1, 
          waitUntil,
          url 
        });

        return { success: true };
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        
        logger.warn('Navigation attempt failed', { 
          attempt: attempt + 1,
          waitUntil,
          error: errorMessage,
          url 
        });

        if (attempt < maxRetries) {
          const delay = config.browser.retryDelayMs * Math.pow(2, attempt);
          logger.debug('Retrying navigation', { delayMs: delay });
          await this.sleep(delay);
        } else {
          return {
            success: false,
            error: `Navigation failed after ${maxRetries + 1} attempts: ${errorMessage}`,
          };
        }
      }
    }

    return { success: false, error: 'Navigation failed unexpectedly' };
  }

  private async generatePDFWithTimeout(page: Page, options: PDFOptions): Promise<Uint8Array> {
    const timeout = config.browser.pdfTimeoutMs;

    const pdfPromise = page.pdf({
      format: (options.format || config.pdf.format) as import('puppeteer').PaperFormat,
      scale: options.scale || config.pdf.scale,
      printBackground: options.printBackground ?? config.pdf.printBackground,
      margin: {
        top: options.margin?.top || config.pdf.margin.top,
        left: options.margin?.left || config.pdf.margin.left,
        right: options.margin?.right || config.pdf.margin.right,
        bottom: options.margin?.bottom || config.pdf.margin.bottom,
      },
    });

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => {
        reject(new Error(`PDF generation timeout after ${timeout}ms`));
      }, timeout);
    });

    return Promise.race([pdfPromise, timeoutPromise]);
  }

  private classifyError(error: unknown): string {
    if (!(error instanceof Error)) {
      return 'UNKNOWN_ERROR';
    }

    const message = error.message.toLowerCase();

    if (message.includes('timeout')) {
      return 'TIMEOUT_ERROR';
    }
    if (message.includes('queue') || message.includes('busy')) {
      return 'SERVER_BUSY';
    }
    if (message.includes('protocol error') || message.includes('target closed')) {
      return 'BROWSER_ERROR';
    }
    if (message.includes('navigation') || message.includes('net::')) {
      return 'NAVIGATION_ERROR';
    }

    return 'INTERNAL_ERROR';
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

export const pdfService = new PDFService();
