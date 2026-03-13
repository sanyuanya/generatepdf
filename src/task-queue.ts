import { config } from "./config";
import { log } from "./logger";

export interface Task<T> {
  id: string;
  execute: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
  timestamp: number;
}

export class TaskQueue {
  private static instance: TaskQueue;
  private queue: Task<unknown>[] = [];
  private running = 0;
  private maxConcurrency: number;
  private maxQueueSize: number;
  private isShuttingDown = false;

  private constructor() {
    this.maxConcurrency = config.concurrency.max;
    this.maxQueueSize = config.concurrency.maxQueueSize;
  }

  public static getInstance(): TaskQueue {
    if (!TaskQueue.instance) {
      TaskQueue.instance = new TaskQueue();
    }
    return TaskQueue.instance;
  }

  private generateId(): string {
    return Date.now() + "-" + Math.random().toString(36).substring(2, 9);
  }

  private async runNext(): Promise<void> {
    if (this.isShuttingDown || this.queue.length === 0) {
      return;
    }

    if (this.running >= this.maxConcurrency) {
      return;
    }

    const task = this.queue.shift();
    if (!task) {
      return;
    }

    this.running++;
    log.debug("Task started", {
      taskId: task.id,
      queueLength: this.queue.length,
      running: this.running,
    });

    try {
      const timeout = new Promise<never>((_, reject) => {
        setTimeout(() => {
          reject(new Error(`Task timeout after ${config.timeout.taskTimeoutMs}ms`));
        }, config.timeout.taskTimeoutMs);
      });

      const result = await Promise.race([task.execute(), timeout]);
      task.resolve(result);
      log.debug("Task completed", {
        taskId: task.id,
        duration: Date.now() - task.timestamp,
      });
    } catch (error) {
      log.debug("Task failed", {
        taskId: task.id,
        error: (error as Error).message,
      });
      task.reject(error);
    } finally {
      this.running--;
      setImmediate(() => this.runNext());
    }
  }

  public enqueue<T>(execute: () => Promise<T>): Promise<T> {
    if (this.isShuttingDown) {
      return Promise.reject(new Error("Service is shutting down"));
    }

    if (this.queue.length >= this.maxQueueSize) {
      log.warn("Task rejected - queue full", {
        queueSize: this.queue.length,
        maxQueueSize: this.maxQueueSize,
      });
      return Promise.reject(
        new Error(
          `Queue is full (max: ${this.maxQueueSize}), please try again later`
        )
      );
    }

    return new Promise<T>((resolve, reject) => {
      const taskId = this.generateId();
      log.debug("Task enqueued", {
        taskId,
        queueLength: this.queue.length + 1,
      });

      const task: Task<T> = {
        id: taskId,
        execute,
        resolve,
        reject,
        timestamp: Date.now(),
      };

      this.queue.push(task as Task<unknown>);
      setImmediate(() => this.runNext());
    });
  }

  public shutdown(): void {
    log.info("Shutting down task queue", {
      queueLength: this.queue.length,
      running: this.running,
    });
    this.isShuttingDown = true;

    for (const task of this.queue) {
      task.reject(new Error("Service is shutting down"));
    }
    this.queue = [];
  }

  public getStats(): {
    running: number;
    queued: number;
    maxConcurrency: number;
    maxQueueSize: number;
  } {
    return {
      running: this.running,
      queued: this.queue.length,
      maxConcurrency: this.maxConcurrency,
      maxQueueSize: this.maxQueueSize,
    };
  }
}

export const taskQueue = TaskQueue.getInstance();
