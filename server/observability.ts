import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

interface MetricsSnapshot {
  requests: number;
  errors: number;
  statusCodes: Record<string, number>;
  averageLatencyMs: number;
  uptimeSeconds: number;
  timestamp: string;
}

const startedAt = Date.now();
const statusCodes: Record<string, number> = {};
let requests = 0;
let errors = 0;
let latencySumMs = 0;
let latencySamples = 0;

export function log(level: 'info' | 'warn' | 'error', message: string, meta: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ timestamp: new Date().toISOString(), level, message, ...meta });
  if (level === 'error') console.error(line);
  else console.log(line);
}

export function requestObservability(req: Request, res: Response, next: NextFunction): void {
  const requestId = String(req.headers['x-request-id'] || crypto.randomUUID());
  req.requestId = requestId;
  res.setHeader('X-Request-ID', requestId);
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }

  const started = performance.now();
  res.on('finish', () => {
    const durationMs = Math.round((performance.now() - started) * 100) / 100;
    requests += 1;
    latencySumMs += durationMs;
    latencySamples += 1;
    const status = String(res.statusCode);
    statusCodes[status] = (statusCodes[status] ?? 0) + 1;
    if (res.statusCode >= 500) errors += 1;

    log('info', 'http_request', {
      requestId,
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      durationMs,
    });
  });
  next();
}

export function getMetricsSnapshot(): MetricsSnapshot {
  return {
    requests,
    errors,
    statusCodes: { ...statusCodes },
    averageLatencyMs: latencySamples === 0 ? 0 : Math.round((latencySumMs / latencySamples) * 100) / 100,
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    timestamp: new Date().toISOString(),
  };
}

export function errorHandler(err: Error, req: Request, res: Response, _next: NextFunction): void {
  log('error', 'request_failed', {
    requestId: req.requestId,
    method: req.method,
    path: req.originalUrl.split('?')[0],
    error: err.message,
    stack: process.env.NODE_ENV === 'production' ? undefined : err.stack,
  });
  if (res.headersSent) return;
  res.status(500).json({
    error: 'Internal server error',
    requestId: req.requestId,
  });
}
