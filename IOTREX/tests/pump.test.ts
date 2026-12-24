import { describe, expect, it } from 'vitest';
import { pumpState, type PumpReading, type PumpRequest } from '@/lib/pump';

const NOW = 1_000_000;
const reading = (change: Partial<PumpReading> = {}): PumpReading => ({ pumpOn: false, rain: false, note: '', at: NOW - 2000, ...change });
const request = (on: boolean, secondsAgo: number): PumpRequest => ({ on, sentAt: NOW - secondsAgo * 1000, stopAt: NOW + 300_000 });

describe('pump state', () => {
  it('shows only what the board reports, never what was asked', () => {
    expect(pumpState(reading(), null, NOW)).toBe('off');
    expect(pumpState(reading({ pumpOn: true }), null, NOW)).toBe('on');
    expect(pumpState(reading(), request(true, 3), NOW)).toBe('switching');
    expect(pumpState(reading({ pumpOn: true }), request(false, 3), NOW)).toBe('switching');
  });

  it('warns when the board does not follow', () => {
    expect(pumpState(reading(), request(true, 40), NOW)).toBe('unconfirmed');
    expect(pumpState(reading({ pumpOn: true }), request(false, 40), NOW)).toBe('unconfirmed');
  });

  it('accepts that the board ended the run itself', () => {
    expect(pumpState(reading({ note: 'rain' }), request(true, 40), NOW)).toBe('off');
    expect(pumpState(reading(), { ...request(true, 400), stopAt: NOW - 1 }, NOW)).toBe('off');
  });

  it('treats old or missing data as not connected', () => {
    expect(pumpState(null, null, NOW)).toBe('offline');
    expect(pumpState(reading({ pumpOn: true, at: NOW - 60_000 }), null, NOW)).toBe('offline');
  });
});
