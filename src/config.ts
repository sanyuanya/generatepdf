export const config = {
  port: process.env.PORT || 3000,
  browser: {
    launchOptions: {
      headless: true,
      args: [
        "--disable-gpu",
        "--disable-dev-shm-usage",
        ...(process.env.BROWSER_NO_SANDBOX === "true"
          ? ["--no-sandbox", "--disable-setuid-sandbox"]
          : []),
      ],
    },
    maxRetries: parseInt(process.env.BROWSER_MAX_RETRIES || "3", 10),
    retryDelayMs: parseInt(process.env.BROWSER_RETRY_DELAY_MS || "1000", 10),
  },
  pagePool: {
    size: parseInt(process.env.BROWSER_POOL_SIZE || "5", 10),
    maxIdleTimeMs: parseInt(process.env.PAGE_MAX_IDLE_MS || "30000", 10),
  },
  concurrency: {
    max: parseInt(process.env.MAX_CONCURRENCY || "5", 10),
    maxQueueSize: parseInt(process.env.MAX_QUEUE_SIZE || "20", 10),
  },
  timeout: {
    pageGotoMs: parseInt(process.env.PAGE_GOTO_TIMEOUT_MS || "30000", 10),
    pdfGenerationMs: parseInt(process.env.PDF_TIMEOUT_MS || "30000", 10),
    taskTimeoutMs: parseInt(process.env.TASK_TIMEOUT_MS || "60000", 10),
  },
  retry: {
    pageGoto: parseInt(process.env.PAGE_GOTO_RETRY || "2", 10),
  },
  security: {
    allowedProtocols: ["http:", "https:"],
    allowedDomains: process.env.ALLOWED_DOMAINS
      ? process.env.ALLOWED_DOMAINS.split(",").map((d) => d.trim())
      : [],
    blockedDomains: process.env.BLOCKED_DOMAINS
      ? process.env.BLOCKED_DOMAINS.split(",").map((d) => d.trim())
      : [],
    enableSSRFProtection: process.env.ENABLE_SSRF_PROTECTION !== "false",
  },
  pdfOptions: {
    format: process.env.PDF_FORMAT || "A4",
    scale: parseFloat(process.env.PDF_SCALE || "0.5"),
    printBackground: process.env.PDF_PRINT_BACKGROUND !== "false",
    margin: {
      top: process.env.PDF_MARGIN_TOP || "50px",
      left: process.env.PDF_MARGIN_LEFT || "40px",
      right: process.env.PDF_MARGIN_RIGHT || "40px",
      bottom: process.env.PDF_MARGIN_BOTTOM || "50px",
    },
  },
};

export type Config = typeof config;
