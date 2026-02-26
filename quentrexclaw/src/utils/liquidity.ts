import type { Candle, LiquidityLevel, Timeframe } from '../types';
import { detectSwings } from './ict';

export function detectLiquiditySweeps(candles: Candle[], timeframe: Timeframe, leftLen = 10, rightLen = 10): LiquidityLevel[] {
  const swings = detectSwings(candles, leftLen, rightLen);
  const levels: LiquidityLevel[] = [];
  for (const swing of swings) {
    const level: LiquidityLevel = {
      id: `liq_${timeframe}_${swing.type}_${swing.time}`,
      price: swing.price, time: swing.time, type: swing.type,
      status: 'ACTIVE', strength: 50, timeframe,
    };
    for (let i = swing.index + 1; i < candles.length; i++) {
      const c = candles[i];
      if (swing.type === 'HIGH' && c.high > swing.price) { level.status = 'SWEPT'; level.sweepTime = c.time; level.sweepCandle = c; break; }
      if (swing.type === 'LOW'  && c.low  < swing.price) { level.status = 'SWEPT'; level.sweepTime = c.time; level.sweepCandle = c; break; }
    }
    levels.push(level);
  }
  return levels;
}

export interface SweepFVGSetup {
  sweep: LiquidityLevel; displacementCandle: Candle;
  fvgEntry: number; fvgTop: number; fvgBottom: number;
  stopLoss: number; direction: 'LONG' | 'SHORT'; quality: number;
}

export function detectSweepFVGSetups(candles: Candle[], levels: LiquidityLevel[], fvgMinSizePct = 0.05): SweepFVGSetup[] {
  const setups: SweepFVGSetup[] = [];
  const sweptLevels = levels.filter(l => l.status === 'SWEPT' && l.sweepCandle);
  for (const level of sweptLevels) {
    const sweepIdx = candles.findIndex(c => c.time === level.sweepTime);
    if (sweepIdx < 1 || sweepIdx >= candles.length - 2) continue;
    for (let i = sweepIdx + 1; i < Math.min(sweepIdx + 6, candles.length - 1); i++) {
      const prev = candles[i - 1], curr = candles[i], next = candles[i + 1];
      if (level.type === 'HIGH') {
        const body = curr.open - curr.close;
        if (body > 0 && next.high < prev.low) {
          const fvgSize = (prev.low - next.high) / prev.low * 100;
          if (fvgSize >= fvgMinSizePct) {
            setups.push({ sweep: level, displacementCandle: curr, fvgEntry: (prev.low + next.high) / 2, fvgTop: prev.low, fvgBottom: next.high, stopLoss: level.price * 1.002, direction: 'SHORT', quality: Math.min(100, Math.round(level.strength * 0.5 + fvgSize * 20)) });
            break;
          }
        }
      } else {
        const body = curr.close - curr.open;
        if (body > 0 && next.low > prev.high) {
          const fvgSize = (next.low - prev.high) / prev.high * 100;
          if (fvgSize >= fvgMinSizePct) {
            setups.push({ sweep: level, displacementCandle: curr, fvgEntry: (next.low + prev.high) / 2, fvgTop: next.low, fvgBottom: prev.high, stopLoss: level.price * 0.998, direction: 'LONG', quality: Math.min(100, Math.round(level.strength * 0.5 + fvgSize * 20)) });
            break;
          }
        }
      }
    }
  }
  return setups.sort((a, b) => b.quality - a.quality);
}
