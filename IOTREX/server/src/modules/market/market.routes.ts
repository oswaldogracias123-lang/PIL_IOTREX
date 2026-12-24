import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { sendError, sendSuccess } from '../../middleware/response.js';
import { getMandiPrices, MarketError, sameDistrict } from './market.js';

export const marketRouter = Router();

const name = z.string().trim().regex(/^[\p{L}\p{M}][\p{L}\p{M}\s&().-]*$/u, 'Use letters only.').max(60);
const querySchema = z.object({ crop: name, state: name, district: name.or(z.literal('')).default('') });

/** Public government data, so no login is needed. */
marketRouter.get(
  '/market/prices',
  asyncHandler(async (req, res) => {
    const query = querySchema.safeParse(req.query);
    if (!query.success) return sendError(req, res, 400, 'VALIDATION_ERROR', 'Give a crop and a state.');
    const { crop, state, district } = query.data;
    try {
      const report = await getMandiPrices(crop, state);
      if (!report) return sendSuccess(req, res, null);
      const near = report.prices.filter((p) => sameDistrict(p.district, district));
      const others = report.prices.filter((p) => !near.includes(p));
      return sendSuccess(req, res, { ...report, district_matches: near.length, prices: [...near, ...others] });
    } catch (err) {
      if (!(err instanceof MarketError)) throw err;
      return sendError(req, res, err.code === 'MARKET_BUSY' ? 429 : 503, err.code, err.message);
    }
  })
);
