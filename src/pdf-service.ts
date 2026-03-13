import { Page, PaperFormat } from "puppeteer";
import { config } from "./config";
import { log } from "./logger";
import { pagePool } from "./page-pool";
import { taskQueue } from "./task-queue";

export interface PdfGenerationOptions {
  url: string;
  format?: PaperFormat;
  scale?: number;
  printBackground?: boolean;
  margin?: {
    top?: string;
    left?: string;
    right?: string;
    bottom?: string;
  };
}

export class PdfService {
  private static instance: PdfService;
  private gotoTimeoutMs: number;
  private pdfTimeoutMs: number;
  private gotoRetry: number;

  private constructor() {
    this.gotoTimeoutMs = config.timeout.pageGotoMs;
    this.pdfTimeoutMs = config.timeout.pdfGenerationMs;
    this.gotoRetry = config.retry.pageGoto;
  }

  public static getInstance(): PdfService {
    if (!PdfService.instance) {
      PdfService.instance = new PdfService();
    }
    return PdfService.instance;
  }

  private async delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async safePageGoto(
    page: Page,
    url: string
  ): Promise<void> {
    let lastError: Error | undefined;

    for (let attempt = 1; attempt <= this.gotoRetry + 1; attempt++) {
      try {
        log.debug("Navigating to URL", { url, attempt, timeout: this.gotoTimeoutMs });

        await Promise.race([
          page.goto(url, {
            waitUntil: ["domcontentloaded", "networkidle0"],
            timeout: this.gotoTimeoutMs,
          }),
          page.waitForNavigation({ waitUntil: "load", timeout: this.gotoTimeoutMs / 2 })
            .catch(() => {}),
        ]);

        await page.evaluate(() => {
          return new Promise<void>((resolve) => {
            if (document.readyState === "complete") {
              resolve();
            } else {
              window.addEventListener("load", () => resolve(), { once: true });
              setTimeout(() => resolve(), 2000);
            }
          });
        });

        await this.delay(500);
        return;
      } catch (error) {
        lastError = error as Error;
        log.debug("Navigation attempt failed", {
          url,
          attempt,
          error: lastError.message,
        });

        if (
          lastError.message.includes("Navigation timeout") ||
          lastError.message.includes("ERR_CONNECTION") ||
          lastError.message.includes("ERR_NAME_NOT_RESOLVED")
        ) {
          if (attempt < this.gotoRetry + 1) {
            await this.delay(1000 * attempt);
            continue;
          }
        }
        break;
      }
    }

    throw lastError || new Error("Navigation failed for unknown reason");
  }

  private async cleanupLongRunningConnections(page: Page): Promise<void> {
    try {
      await page.evaluate(() => {
        if (window.EventSource) {
          const eventSources = (window.EventSource as any).instances || [];
          for (const es of eventSources) {
            es.close();
          }
        }

        const websockets = (window as any).websockets || [];
        for (const ws of websockets) {
          ws.close();
        }

        const xhr = new XMLHttpRequest();
        xhr.abort();
      });
    } catch {}
  }

  private async generatePdfWithPage(
    page: Page,
    url: string,
    options?: Partial<PdfGenerationOptions>
  ): Promise<string> {
    await page.setBypassCSP(true);

    try {
      await this.safePageGoto(page, url);
    } catch (error) {
      const err = error as Error;
      if (
        !err.message.includes("Navigation timeout") &&
        !err.message.includes("Timeout")
      ) {
        throw error;
      }
      log.debug("Continuing after partial load timeout", { url });
    }

    await this.cleanupLongRunningConnections(page);

    const pdfOptions = {
      ...config.pdfOptions,
      ...options,
    };

    log.debug("Generating PDF", { url, options: pdfOptions });

    const pdfUint8Array = await Promise.race([
      page.pdf({
        format: pdfOptions.format as PaperFormat,
        scale: pdfOptions.scale,
        printBackground: pdfOptions.printBackground,
        margin: pdfOptions.margin,
        timeout: this.pdfTimeoutMs,
      }),
      new Promise<never>((_, reject) => {
        setTimeout(
          () => reject(new Error(`PDF generation timeout after ${this.pdfTimeoutMs}ms`)),
          this.pdfTimeoutMs + 5000
        );
      }),
    ]);

    const base64 = Buffer.from(pdfUint8Array).toString("base64");
    log.debug("PDF generated successfully", { url, size: base64.length });
    return base64;
  }

  public async generatePdf(
    url: string,
    options?: Partial<PdfGenerationOptions>
  ): Promise<string> {
    return taskQueue.enqueue(async () => {
      let page: Page | null = null;
      let destroyPage = false;

      try {
        page = await pagePool.acquire();
        return await this.generatePdfWithPage(page, url, options);
      } catch (error) {
        destroyPage = true;
        log.error("PDF generation failed", {
          url,
          error: (error as Error).message,
          stack: (error as Error).stack,
        });
        throw error;
      } finally {
        if (page) {
          await pagePool.release(page, destroyPage);
        }
      }
    });
  }
}

export const pdfService = PdfService.getInstance();
