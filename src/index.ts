import { Elysia } from 'elysia';
import { config, validateConfig } from './config';
import { logger } from './logger';
import { browserManager } from './browser/manager';
import { pagePool } from './browser/page-pool';
import { setupPDFRoutes } from './routes/pdf-route';

async function main() {
  logger.info('Starting PDF generation service');

  const configErrors = validateConfig();
  if (configErrors.length > 0) {
    logger.error('Configuration validation failed', new Error(configErrors.join('; ')));
    process.exit(1);
  }

  try {
    await browserManager.initialize();
    await pagePool.initialize();
    logger.info('Browser and page pool initialized successfully');
  } catch (error) {
    logger.error('Failed to initialize browser', error);
    process.exit(1);
  }

  const app = new Elysia();

  app.onError(({ code, error, set }) => {
    logger.error('Unhandled error', error, { code });
    set.status = 500;
    return {
      message: 'Internal server error',
      code: 'internal_error',
      data: '',
      errorCode: 'INTERNAL_ERROR',
    };
  });

  setupPDFRoutes(app);

  app.get('/health', () => {
    const stats = pagePool.getStats();
    const healthy = browserManager.isHealthy();
    
    return {
      status: healthy ? 'healthy' : 'unhealthy',
      browser: healthy ? 'connected' : 'disconnected',
      pool: stats,
    };
  });

  const server = app.listen({
    port: config.server.port,
    hostname: config.server.host,
  });

  logger.info(`PDF generation service is running at ${config.server.host}:${config.server.port}`);

  setupGracefulShutdown();

  return server;
}

function setupGracefulShutdown(): void {
  let isShuttingDown = false;

  const shutdown = async (signal: string) => {
    if (isShuttingDown) {
      logger.info('Shutdown already in progress...');
      return;
    }
    
    isShuttingDown = true;
    logger.info(`Received ${signal}, starting graceful shutdown...`);

    const shutdownTimeout = setTimeout(() => {
      logger.error('Graceful shutdown timed out, forcing exit');
      process.exit(1);
    }, 30000);

    try {
      await pagePool.shutdown();
      await browserManager.shutdown();
      
      clearTimeout(shutdownTimeout);
      logger.info('Graceful shutdown completed');
      process.exit(0);
    } catch (error) {
      logger.error('Error during shutdown', error);
      clearTimeout(shutdownTimeout);
      process.exit(1);
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  process.on('uncaughtException', (error) => {
    logger.error('Uncaught exception', error);
    shutdown('uncaughtException');
  });

  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled rejection', reason instanceof Error ? reason : new Error(String(reason)));
  });
}

main().catch((error) => {
  logger.error('Failed to start service', error);
  process.exit(1);
});
