import { config } from '../config';
import { createLogger } from '../logger';

const logger = createLogger('url-validator');

export interface ValidationResult {
  valid: boolean;
  error?: string;
  normalizedUrl?: string;
}

export class URLValidator {
  private blockedHosts: Set<string>;
  private blockedIpPrefixes: string[];
  private cloudMetadataHosts: Set<string>;
  private allowlist: string[] | null;
  private denylist: string[] | null;

  constructor() {
    this.blockedHosts = new Set(config.security.blockedHosts.map(h => h.toLowerCase()));
    this.blockedIpPrefixes = config.security.blockedIpPrefixes;
    this.cloudMetadataHosts = new Set(config.security.cloudMetadataHosts.map(h => h.toLowerCase()));
    this.allowlist = config.security.allowlist;
    this.denylist = config.security.denylist;
  }

  validate(urlString: string): ValidationResult {
    if (!urlString || typeof urlString !== 'string') {
      return { valid: false, error: 'URL is required and must be a string' };
    }

    const trimmedUrl = urlString.trim();
    if (!trimmedUrl) {
      return { valid: false, error: 'URL cannot be empty' };
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmedUrl);
    } catch (e) {
      logger.warn('URL parse failed', { url: trimmedUrl });
      return { valid: false, error: 'Invalid URL format' };
    }

    const protocol = parsed.protocol.toLowerCase();
    if (!config.security.allowedProtocols.includes(protocol)) {
      logger.warn('Blocked protocol', { protocol, url: trimmedUrl });
      return { valid: false, error: `Protocol '${protocol}' is not allowed. Only HTTP/HTTPS are supported.` };
    }

    if (config.security.blockedProtocols.includes(protocol)) {
      logger.warn('Explicitly blocked protocol', { protocol, url: trimmedUrl });
      return { valid: false, error: `Protocol '${protocol}' is blocked for security reasons.` };
    }

    const hostname = parsed.hostname.toLowerCase();

    if (this.blockedHosts.has(hostname)) {
      logger.warn('Blocked localhost/internal host', { hostname, url: trimmedUrl });
      return { valid: false, error: 'Access to localhost and internal addresses is not allowed.' };
    }

    if (this.isBlockedIp(hostname)) {
      logger.warn('Blocked internal IP', { hostname, url: trimmedUrl });
      return { valid: false, error: 'Access to internal IP addresses is not allowed.' };
    }

    if (this.cloudMetadataHosts.has(hostname)) {
      logger.warn('Blocked cloud metadata host', { hostname, url: trimmedUrl });
      return { valid: false, error: 'Access to cloud metadata services is not allowed.' };
    }

    if (this.denylist && this.denylist.length > 0) {
      for (const denied of this.denylist) {
        if (this.matchesDomainPattern(hostname, denied)) {
          logger.warn('URL matches denylist', { hostname, pattern: denied, url: trimmedUrl });
          return { valid: false, error: `Access to '${hostname}' is blocked by policy.` };
        }
      }
    }

    if (this.allowlist && this.allowlist.length > 0) {
      let allowed = false;
      for (const allowedPattern of this.allowlist) {
        if (this.matchesDomainPattern(hostname, allowedPattern)) {
          allowed = true;
          break;
        }
      }
      if (!allowed) {
        logger.warn('URL not in allowlist', { hostname, url: trimmedUrl });
        return { valid: false, error: `Access to '${hostname}' is not allowed. Domain must be in the allowlist.` };
      }
    }

    const normalizedUrl = parsed.toString();
    logger.debug('URL validation passed', { hostname, url: normalizedUrl });
    
    return { valid: true, normalizedUrl };
  }

  private isBlockedIp(hostname: string): boolean {
    const ipv4Pattern = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
    const match = hostname.match(ipv4Pattern);
    
    if (match) {
      const parts = match.slice(1).map(Number);
      if (parts.some(p => p > 255)) {
        return false;
      }
      
      if (parts[0] === 127) {
        return true;
      }
    }

    for (const prefix of this.blockedIpPrefixes) {
      if (hostname.startsWith(prefix)) {
        return true;
      }
    }

    return false;
  }

  private matchesDomainPattern(hostname: string, pattern: string): boolean {
    const lowerPattern = pattern.toLowerCase();
    const lowerHostname = hostname.toLowerCase();

    if (lowerPattern === lowerHostname) {
      return true;
    }

    if (lowerPattern.startsWith('*.')) {
      const suffix = lowerPattern.slice(1);
      if (lowerHostname.endsWith(suffix)) {
        return true;
      }
    }

    if (lowerHostname.endsWith('.' + lowerPattern)) {
      return true;
    }

    return false;
  }
}

export const urlValidator = new URLValidator();
