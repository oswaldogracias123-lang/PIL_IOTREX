import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      user?: {
        id: string;
        email: string;
        accessToken: string;
      };
    }
  }
}

export function attachRequestId(req: Request, res: Response, next: NextFunction) {
  const id = `req_${crypto.randomUUID().slice(0, 12)}`;
  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
}

export function sendSuccess<T>(
  req: Request,
  res: Response,
  data: T,
  status = 200,
  extraMeta?: Record<string, unknown>
) {
  return res.status(status).json({
    success: true,
    data,
    meta: {
      request_id: req.requestId,
      timestamp: new Date().toISOString(),
      ...extraMeta,
    },
  });
}

export function sendError(
  req: Request,
  res: Response,
  status: number,
  code: string,
  message: string,
  details: unknown[] = []
) {
  return res.status(status).json({
    success: false,
    error: { code, message, details },
    meta: {
      request_id: req.requestId,
      timestamp: new Date().toISOString(),
    },
  });
}
