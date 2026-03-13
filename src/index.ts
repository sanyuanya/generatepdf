import { Elysia, t } from "elysia";
import { config } from "./config";
import { browserManager } from "./browser-manager";
import { pagePool } from "./page-pool";
import { taskQueue } from "./task-queue";
import { urlValidator } from "./url-validator";
import { pdfService } from "./pdf-service";
import { log } from "./logger";

export interface ApiResponse<T = unknown> {
  message: string;
  code: "success" | "failure" | "validation_error" | "queue_full" | "timeout";
  data?: T;
}

function successResponse(data: string): ApiResponse<string> {
  return {
    message: "ok",
    code: "success",
    data,
  };
}

function errorResponse(message: string, code: ApiResponse["code"] = "failure"): ApiResponse {
  return {
    message,
    code,
  };
}

let isShuttingDown = false;

async function gracefulShutdown() {
  if (isShuttingDown) return;
  isShuttingDown = true;

  log.info("Graceful shutdown initiated");

  try {
    taskQueue.shutdown();
  } catch (e) {}

  try {
    await pagePool.shutdown();
  } catch (e) {}

  try {
    await browserManager.shutdown();
  } catch (e) {}

  log.info("Graceful shutdown complete");
  process.exit(0);
}

process.on("SIGINT", gracefulShutdown);
process.on("SIGTERM", gracefulShutdown);
process.on("uncaughtException", (error) => {
  log.error("Uncaught exception", { error: error.message, stack: error.stack });
});
process.on("unhandledRejection", (reason) => {
  log.error("Unhandled rejection", { reason: String(reason) });
});

const app = new Elysia()
  .onError(({ code, error }) => {
    const err = error as Error;
    const errorMessage = err.message || String(error);
    log.error("Request error", { code, error: errorMessage });

    if (code === "VALIDATION") {
      return errorResponse(JSON.stringify(error), "validation_error");
    }

    if (errorMessage.includes("queue is full")) {
      return errorResponse(errorMessage, "queue_full");
    }

    if (errorMessage.includes("timeout") || errorMessage.includes("Timeout")) {
      return errorResponse(errorMessage, "timeout");
    }

    return errorResponse(errorMessage);
  })
  .get("/health", async () => {
    if (isShuttingDown || browserManager.getIsShuttingDown()) {
      return errorResponse("Service shutting down", "failure");
    }

    const pageStats = pagePool.getStats();
    const queueStats = taskQueue.getStats();

    return {
      message: "ok",
      code: "success",
      data: {
        status: "healthy",
        pagePool: pageStats,
        taskQueue: queueStats,
      },
    };
  })
  .post(
    "/generatepdf",
    async ({ body }) => {
      const url = body.url;

      const validation = await urlValidator.validate(url);
      if (!validation.isValid) {
        log.warn("URL validation failed", { url, error: validation.error });
        return errorResponse(validation.error || "Invalid URL", "validation_error");
      }

      log.info("PDF generation request", { url });

      try {
        const pdfBase64 = await pdfService.generatePdf(url);
        log.info("PDF generation succeeded", { url, size: pdfBase64.length });
        return successResponse(pdfBase64);
      } catch (error) {
        const err = error as Error;
        log.error("PDF generation failed", { url, error: err.message });

        if (err.message.includes("queue is full")) {
          return errorResponse(err.message, "queue_full");
        }

        if (err.message.includes("timeout") || err.message.includes("Timeout")) {
          return errorResponse(err.message, "timeout");
        }

        return errorResponse(err.message);
      }
    },
    {
      body: t.Object({
        url: t.String({
          error: "需要一个有效的URL地址",
        }),
      }),
    }
  );

async function initialize() {
  log.info("Starting PDF generation service...");

  try {
    log.info("Initializing browser...");
    await browserManager.initialize();

    log.info("Initializing page pool...");
    await pagePool.initialize();

    app.listen(config.port);

    log.info(`🦊 Elysia is running at ${app.server?.hostname}:${app.server?.port}`);
    log.info("Service initialized successfully");
  } catch (error) {
    log.error("Failed to initialize service", {
      error: (error as Error).message,
      stack: (error as Error).stack,
    });
    process.exit(1);
  }
}

initialize();
