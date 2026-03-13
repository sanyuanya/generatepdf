export interface Config {
  server: {
    port: number;
    host: string;
  };
  browser: {
    poolSize: number;
    maxConcurrency: number;
    maxQueueSize: number;
    pageGotoTimeoutMs: number;
    pdfTimeoutMs: number;
    retryAttempts: number;
    retryDelayMs: number;
    headless: boolean;
    args: string[];
    enableNoSandbox: boolean;
    enableDangerousArgs: boolean;
  };
  security: {
    allowedProtocols: string[];
    blockedProtocols: string[];
    blockedHosts: string[];
    blockedIpPrefixes: string[];
    cloudMetadataHosts: string[];
    allowlist: string[] | null;
    denylist: string[] | null;
  };
  pdf: {
    format: string;
    scale: number;
    printBackground: boolean;
    margin: {
      top: string;
      left: string;
      right: string;
      bottom: string;
    };
  };
}

function parseNumber(value: string | undefined, defaultValue: number): number {
  if (!value) return defaultValue;
  const parsed = parseInt(value, 10);
  return isNaN(parsed) ? defaultValue : parsed;
}

function parseStringArray(value: string | undefined): string[] | null {
  if (!value) return null;
  return value.split(',').map(s => s.trim()).filter(Boolean);
}

function parseBoolean(value: string | undefined, defaultValue: boolean): boolean {
  if (!value) return defaultValue;
  return value.toLowerCase() === 'true' || value === '1';
}

export const config: Config = {
  server: {
    port: parseNumber(process.env.PORT, 3000),
    host: process.env.HOST || '0.0.0.0',
  },
  browser: {
    poolSize: parseNumber(process.env.BROWSER_POOL_SIZE, 3),
    maxConcurrency: parseNumber(process.env.MAX_CONCURRENCY, 5),
    maxQueueSize: parseNumber(process.env.MAX_QUEUE_SIZE, 100),
    pageGotoTimeoutMs: parseNumber(process.env.PAGE_GOTO_TIMEOUT_MS, 30000),
    pdfTimeoutMs: parseNumber(process.env.PDF_TIMEOUT_MS, 60000),
    retryAttempts: parseNumber(process.env.RETRY_ATTEMPTS, 2),
    retryDelayMs: parseNumber(process.env.RETRY_DELAY_MS, 1000),
    headless: parseBoolean(process.env.BROWSER_HEADLESS, true),
    args: process.env.BROWSER_ARGS?.split(',').map(s => s.trim()).filter(Boolean) || [],
    enableNoSandbox: parseBoolean(process.env.ENABLE_NO_SANDBOX, false),
    enableDangerousArgs: parseBoolean(process.env.ENABLE_DANGEROUS_ARGS, false),
  },
  security: {
    allowedProtocols: ['http:', 'https:'],
    blockedProtocols: ['file:', 'ftp:', 'data:', 'javascript:', 'vbscript:', 'about:', 'blob:'],
    blockedHosts: [
      'localhost',
      '127.0.0.1',
      '0.0.0.0',
      '::1',
      '[::1]',
      '[0:0:0:0:0:0:0:1]',
    ],
    blockedIpPrefixes: [
      '10.',
      '172.16.',
      '172.17.',
      '172.18.',
      '172.19.',
      '172.20.',
      '172.21.',
      '172.22.',
      '172.23.',
      '172.24.',
      '172.25.',
      '172.26.',
      '172.27.',
      '172.28.',
      '172.29.',
      '172.30.',
      '172.31.',
      '192.168.',
      '169.254.',
      'fc00:',
      'fe80:',
    ],
    cloudMetadataHosts: [
      '169.254.169.254',
      'metadata.google.internal',
      'metadata.aws.internal',
      '169.254.170.2',
      '100.100.100.200',
    ],
    allowlist: parseStringArray(process.env.URL_ALLOWLIST),
    denylist: parseStringArray(process.env.URL_DENYLIST),
  },
  pdf: {
    format: process.env.PDF_FORMAT || 'A4',
    scale: parseNumber(process.env.PDF_SCALE, 100) / 100,
    printBackground: parseBoolean(process.env.PDF_PRINT_BACKGROUND, true),
    margin: {
      top: process.env.PDF_MARGIN_TOP || '50px',
      left: process.env.PDF_MARGIN_LEFT || '40px',
      right: process.env.PDF_MARGIN_RIGHT || '40px',
      bottom: process.env.PDF_MARGIN_BOTTOM || '50px',
    },
  },
};

export function validateConfig(): string[] {
  const errors: string[] = [];

  if (config.browser.poolSize < 1) {
    errors.push('BROWSER_POOL_SIZE must be at least 1');
  }
  if (config.browser.maxConcurrency < 1) {
    errors.push('MAX_CONCURRENCY must be at least 1');
  }
  if (config.browser.maxQueueSize < 0) {
    errors.push('MAX_QUEUE_SIZE must be non-negative');
  }
  if (config.browser.pageGotoTimeoutMs < 1000) {
    errors.push('PAGE_GOTO_TIMEOUT_MS must be at least 1000ms');
  }
  if (config.browser.pdfTimeoutMs < 1000) {
    errors.push('PDF_TIMEOUT_MS must be at least 1000ms');
  }

  if (config.browser.enableDangerousArgs) {
    console.warn('[WARNING] ENABLE_DANGEROUS_ARGS is enabled. This includes high-risk browser flags.');
  }
  if (config.browser.enableNoSandbox) {
    console.warn('[WARNING] ENABLE_NO_SANDBOX is enabled. This reduces browser security isolation.');
  }

  return errors;
}
