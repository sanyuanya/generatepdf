import { Elysia, t } from 'elysia';
import { pdfService, PDFOptions } from '../services/pdf-service';
import { urlValidator } from '../security/url-validator';
import { createLogger } from '../logger';

const logger = createLogger('pdf-route');

const GeneratePDFBody = t.Object({
  url: t.String({
    error: 'URL is required and must be a string',
    minLength: 1,
  }),
  format: t.Optional(t.String()),
  scale: t.Optional(t.Number()),
  printBackground: t.Optional(t.Boolean()),
  margin: t.Optional(t.Object({
    top: t.Optional(t.String()),
    left: t.Optional(t.String()),
    right: t.Optional(t.String()),
    bottom: t.Optional(t.String()),
  })),
  waitUntil: t.Optional(t.Union([
    t.Literal('load'),
    t.Literal('domcontentloaded'),
    t.Literal('networkidle0'),
    t.Literal('networkidle2'),
  ])),
  timeout: t.Optional(t.Number()),
});

type GeneratePDFBodyType = typeof GeneratePDFBody.static;

interface SuccessResponse {
  message: string;
  code: string;
  data: string;
}

interface ErrorResponse {
  message: string;
  code: string;
  data: string;
  errorCode?: string;
}

export function setupPDFRoutes(app: Elysia): Elysia {
  return app.post('/generatepdf', async ({ body, set }): Promise<SuccessResponse | ErrorResponse> => {
    const requestBody = body as GeneratePDFBodyType;
    
    logger.info('PDF generation request received', { url: requestBody.url });

    const validation = urlValidator.validate(requestBody.url);
    if (!validation.valid) {
      logger.warn('URL validation failed', { 
        url: requestBody.url, 
        reason: validation.error 
      });
      
      set.status = 400;
      return {
        message: validation.error || 'Invalid URL',
        code: 'validation_error',
        data: '',
        errorCode: 'INVALID_URL',
      };
    }

    const pdfOptions: PDFOptions = {
      url: validation.normalizedUrl!,
      format: requestBody.format,
      scale: requestBody.scale,
      printBackground: requestBody.printBackground,
      margin: requestBody.margin,
      waitUntil: requestBody.waitUntil,
      timeout: requestBody.timeout,
    };

    const result = await pdfService.generatePDF(pdfOptions);

    if (result.success) {
      return {
        message: 'ok',
        code: 'success',
        data: result.data!,
      };
    } else {
      const statusCode = getHTTPStatusFromErrorCode(result.errorCode);
      set.status = statusCode;
      
      return {
        message: result.error || 'PDF generation failed',
        code: 'failure',
        data: '',
        errorCode: result.errorCode,
      };
    }
  }, {
    body: GeneratePDFBody,
    error({ code, error, set }) {
      if (code === 'VALIDATION') {
        logger.warn('Request validation failed', { error: String(error) });
        set.status = 400;
        return {
          message: 'Invalid request body',
          code: 'validation_error',
          data: '',
          errorCode: 'INVALID_REQUEST',
        };
      }
      
      logger.error('Unexpected error in route handler', error);
      set.status = 500;
      return {
        message: 'Internal server error',
        code: 'internal_error',
        data: '',
        errorCode: 'INTERNAL_ERROR',
      };
    },
  });
}

function getHTTPStatusFromErrorCode(errorCode?: string): number {
  switch (errorCode) {
    case 'INVALID_URL':
    case 'INVALID_REQUEST':
      return 400;
    case 'SERVER_BUSY':
      return 503;
    case 'TIMEOUT_ERROR':
      return 504;
    case 'NAVIGATION_ERROR':
      return 502;
    default:
      return 500;
  }
}
