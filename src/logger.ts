export interface LogEntry {
  timestamp: string;
  level: "info" | "warn" | "error" | "debug";
  message: string;
  context?: Record<string, unknown>;
}

function formatLog(entry: LogEntry): string {
  return JSON.stringify(entry);
}

export function logger() {
  return {
    info: (message: string, context?: Record<string, unknown>) => {
      console.log(
        formatLog({
          timestamp: new Date().toISOString(),
          level: "info",
          message,
          context,
        })
      );
    },
    warn: (message: string, context?: Record<string, unknown>) => {
      console.warn(
        formatLog({
          timestamp: new Date().toISOString(),
          level: "warn",
          message,
          context,
        })
      );
    },
    error: (message: string, context?: Record<string, unknown>) => {
      console.error(
        formatLog({
          timestamp: new Date().toISOString(),
          level: "error",
          message,
          context,
        })
      );
    },
    debug: (message: string, context?: Record<string, unknown>) => {
      console.debug(
        formatLog({
          timestamp: new Date().toISOString(),
          level: "debug",
          message,
          context,
        })
      );
    },
  };
}

export const log = logger();
