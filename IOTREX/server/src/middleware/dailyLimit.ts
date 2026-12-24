import type { NextFunction, Request, Response } from 'express';
import { sendError } from './response.js';

/**
 * Returns a function that is true while today's number is not used up.
 * Counted per server process. It protects the shared Gemini quota from one busy day.
 */
export function dailyCounter(perDay: number): () => boolean {
  let day = '';
  let used = 0;
  return () => {
    const today = new Date().toISOString().slice(0, 10);
    if (day !== today) {
      day = today;
      used = 0;
    }
    return used < perDay && ++used > 0;
  };
}

export function dailyLimit(perDay: number, message: string) {
  const allowed = dailyCounter(perDay);
  return (req: Request, res: Response, next: NextFunction) =>
    allowed() ? next() : sendError(req, res, 429, 'DAILY_LIMIT', message);
}
