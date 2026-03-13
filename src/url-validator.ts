import { config } from "./config";
import { log } from "./logger";

const BLOCKED_PROTOCOLS = ["file:", "ftp:", "data:", "javascript:", "mailto:", "tel:"];

const BLOCKED_IPS = [
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "::ffff:127.0.0.1",
  "localhost",
];

const CLOUD_METADATA_IPS = [
  "169.254.169.254",
  "fd00:ec2::254",
  "169.254.170.2",
];

const PRIVATE_IP_RANGES = [
  /^10\./,
  /^172\.(1[6-9]|2[0-9]|3[0-1])\./,
  /^192\.168\./,
  /^fc00:/i,
  /^fd00:/i,
  /^fe80:/i,
];

function isPrivateIP(ip: string): boolean {
  return PRIVATE_IP_RANGES.some((range) => range.test(ip));
}

function isLinkLocal(ip: string): boolean {
  return ip.startsWith("169.254.") || ip.toLowerCase().startsWith("fe80:");
}

export interface ValidationResult {
  isValid: boolean;
  error?: string;
}

export class UrlValidator {
  private allowedProtocols: string[];
  private allowedDomains: string[];
  private blockedDomains: string[];
  private enableSSRFProtection: boolean;

  constructor() {
    this.allowedProtocols = config.security.allowedProtocols;
    this.allowedDomains = config.security.allowedDomains;
    this.blockedDomains = config.security.blockedDomains;
    this.enableSSRFProtection = config.security.enableSSRFProtection;
  }

  private normalizeUrl(urlString: string): string {
    let normalized = urlString.trim();
    if (!normalized.match(/^[a-zA-Z][a-zA-Z0-9+\-.]*:/)) {
      normalized = "http://" + normalized;
    }
    return normalized;
  }

  private async resolveHostname(hostname: string): Promise<string[]> {
    try {
      const dns = await import("dns");
      return new Promise((resolve) => {
        dns.lookup(
          hostname,
          { all: true, family: undefined },
          (err, addresses) => {
            if (err) {
              resolve([]);
            } else {
              resolve(addresses.map((a) => a.address));
            }
          }
        );
      });
    } catch {
      return [];
    }
  }

  private async checkSSRF(url: URL): Promise<ValidationResult> {
    if (!this.enableSSRFProtection) {
      return { isValid: true };
    }

    const hostname = url.hostname.toLowerCase();

    if (BLOCKED_IPS.includes(hostname)) {
      return {
        isValid: false,
        error: `Access to '${hostname}' is forbidden (SSRF protection)`,
      };
    }

    if (CLOUD_METADATA_IPS.some((ip) => hostname.includes(ip))) {
      return {
        isValid: false,
        error: "Access to cloud metadata service is forbidden",
      };
    }

    if (isPrivateIP(hostname)) {
      return {
        isValid: false,
        error: `Access to private network '${hostname}' is forbidden`,
      };
    }

    if (isLinkLocal(hostname)) {
      return {
        isValid: false,
        error: `Access to link-local address '${hostname}' is forbidden`,
      };
    }

    const ipAddresses = await this.resolveHostname(hostname);
    for (const ip of ipAddresses) {
      if (
        BLOCKED_IPS.includes(ip) ||
        CLOUD_METADATA_IPS.includes(ip) ||
        isPrivateIP(ip) ||
        isLinkLocal(ip)
      ) {
        return {
          isValid: false,
          error: `Resolved IP '${ip}' for '${hostname}' is forbidden`,
        };
      }
    }

    return { isValid: true };
  }

  private checkProtocol(url: URL): ValidationResult {
    const protocol = url.protocol.toLowerCase();

    if (BLOCKED_PROTOCOLS.includes(protocol)) {
      return {
        isValid: false,
        error: `Protocol '${protocol}' is not allowed`,
      };
    }

    if (!this.allowedProtocols.includes(protocol)) {
      return {
        isValid: false,
        error: `Protocol '${protocol}' is not allowed, only ${this.allowedProtocols.join(
          ", "
        )} are allowed`,
      };
    }

    return { isValid: true };
  }

  private checkDomain(url: URL): ValidationResult {
    const hostname = url.hostname.toLowerCase();

    if (this.blockedDomains.length > 0) {
      for (const blockedDomain of this.blockedDomains) {
        if (
          hostname === blockedDomain.toLowerCase() ||
          hostname.endsWith("." + blockedDomain.toLowerCase())
        ) {
          return {
            isValid: false,
            error: `Domain '${hostname}' is blocked`,
          };
        }
      }
    }

    if (this.allowedDomains.length > 0) {
      let allowed = false;
      for (const allowedDomain of this.allowedDomains) {
        const domainLower = allowedDomain.toLowerCase();
        if (
          hostname === domainLower ||
          hostname.endsWith("." + domainLower)
        ) {
          allowed = true;
          break;
        }
      }
      if (!allowed) {
        return {
          isValid: false,
          error: `Domain '${hostname}' is not in the allowed list`,
        };
      }
    }

    return { isValid: true };
  }

  public async validate(urlString: string): Promise<ValidationResult> {
    if (!urlString || typeof urlString !== "string") {
      return { isValid: false, error: "URL must be a non-empty string" };
    }

    try {
      const normalizedUrl = this.normalizeUrl(urlString);
      const url = new URL(normalizedUrl);

      log.debug("Validating URL", {
        original: urlString,
        normalized: normalizedUrl,
        protocol: url.protocol,
        hostname: url.hostname,
      });

      const protocolCheck = this.checkProtocol(url);
      if (!protocolCheck.isValid) {
        return protocolCheck;
      }

      const domainCheck = this.checkDomain(url);
      if (!domainCheck.isValid) {
        return domainCheck;
      }

      const ssrfCheck = await this.checkSSRF(url);
      if (!ssrfCheck.isValid) {
        return ssrfCheck;
      }

      return { isValid: true };
    } catch (error) {
      log.debug("URL validation error", {
        url: urlString,
        error: (error as Error).message,
      });
      return { isValid: false, error: `Invalid URL: ${(error as Error).message}` };
    }
  }
}

export const urlValidator = new UrlValidator();
