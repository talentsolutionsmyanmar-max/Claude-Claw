import type { Candle, SwingPoint, StructurePoint, OrderBlock, FairValueGap, PDArray, Timeframe } from '../types';

export function detectSwings(candles: Candle[], leftLen = 5, rightLen = 5): SwingPoint[] {
  const swings: SwingPoint[] = [];
  for (let i = leftLen; i < candles.length - rightLen; i++) {
    const c = candles[i];
    let isHigh = true, isLow = true;
    for (let j = i - leftLen; j <= i + rightLen; j++) {
      if (j !== i) {
        if (candles[j].high >= c.high) isHigh = false;
        if (candles[j].low  <= c.low)  isLow  = false;
      }
    }
    if (isHigh) swings.push({ index: i, time: c.time, price: c.high, type: 'HIGH' });
    if (isLow)  swings.push({ index: i, time: c.time, price: c.low,  type: 'LOW'  });
  }
  return swings.sort((a, b) => a.index - b.index);
}

export function detectMarketStructure(candles: Candle[], swings: SwingPoint[]): StructurePoint[] {
  const points: StructurePoint[] = [];
  if (swings.length < 4) return points;
  let trend: 'UP' | 'DOWN' = swings[0].type === 'LOW' ? 'UP' : 'DOWN';
  let lastHigh = swings.find(s => s.type === 'HIGH');
  let lastLow  = swings.find(s => s.type === 'LOW');
  for (let i = 1; i < candles.length; i++) {
    const candle = candles[i];
    if (lastHigh && candle.high > lastHigh.price) {
      const isBOS = trend === 'UP';
      points.push({ time: candle.time, price: lastHigh.price, type: isBOS ? 'BOS_BULL' : 'CHoCH_BULL', confirmed: candle.close > lastHigh.price, candle });
      if (!isBOS) trend = 'UP';
      const newH = swings.filter(s => s.type === 'HIGH' && s.index <= i).sort((a, b) => b.index - a.index)[0];
      if (newH) lastHigh = newH;
    }
    if (lastLow && candle.low < lastLow.price) {
      const isBOS = trend === 'DOWN';
      points.push({ time: candle.time, price: lastLow.price, type: isBOS ? 'BOS_BEAR' : 'CHoCH_BEAR', confirmed: candle.close < lastLow.price, candle });
      if (!isBOS) trend = 'DOWN';
      const newL = swings.filter(s => s.type === 'LOW' && s.index <= i).sort((a, b) => b.index - a.index)[0];
      if (newL) lastLow = newL;
    }
  }
  return points;
}

export function detectOrderBlocks(candles: Candle[], structurePoints: StructurePoint[], timeframe: Timeframe): OrderBlock[] {
  const blocks: OrderBlock[] = [];
  const avgVol = candles.reduce((s, c) => s + c.volume, 0) / (candles.length || 1);
  for (const sp of structurePoints) {
    const spIdx = candles.findIndex(c => c.time >= sp.time);
    if (spIdx < 3) continue;
    if (sp.type === 'BOS_BULL' || sp.type === 'CHoCH_BULL') {
      for (let j = spIdx - 1; j >= Math.max(0, spIdx - 20); j--) {
        const c = candles[j];
        if (c.close < c.open) {
          blocks.push({ id: `ob_bull_${c.time}`, type: 'BULLISH', top: c.open, bottom: c.low, time: c.time, mitigated: false, volume: c.volume, strength: Math.round(Math.min(100, (c.volume / avgVol) * 50)), timeframe });
          break;
        }
      }
    }
    if (sp.type === 'BOS_BEAR' || sp.type === 'CHoCH_BEAR') {
      for (let j = spIdx - 1; j >= Math.max(0, spIdx - 20); j--) {
        const c = candles[j];
        if (c.close > c.open) {
          blocks.push({ id: `ob_bear_${c.time}`, type: 'BEARISH', top: c.high, bottom: c.open, time: c.time, mitigated: false, volume: c.volume, strength: Math.round(Math.min(100, (c.volume / avgVol) * 50)), timeframe });
          break;
        }
      }
    }
  }
  for (const ob of blocks) {
    const obIdx = candles.findIndex(c => c.time >= ob.time);
    for (let i = obIdx + 1; i < candles.length; i++) {
      const c = candles[i];
      if (ob.type === 'BULLISH' && c.low <= ob.bottom) { ob.mitigated = true; ob.mitigationTime = c.time; break; }
      if (ob.type === 'BEARISH' && c.high >= ob.top)   { ob.mitigated = true; ob.mitigationTime = c.time; break; }
    }
  }
  return blocks;
}

export function detectFVGs(candles: Candle[], timeframe: Timeframe): FairValueGap[] {
  const fvgs: FairValueGap[] = [];
  for (let i = 1; i < candles.length - 1; i++) {
    const prev = candles[i - 1], curr = candles[i], next = candles[i + 1];
    if (next.low > prev.high) {
      const top = next.low, bottom = prev.high;
      fvgs.push({ id: `fvg_bull_${curr.time}`, type: 'BULLISH', top, bottom, midpoint: (top + bottom) / 2, time: curr.time, filled: false, fillPercent: 0, timeframe });
    }
    if (next.high < prev.low) {
      const top = prev.low, bottom = next.high;
      fvgs.push({ id: `fvg_bear_${curr.time}`, type: 'BEARISH', top, bottom, midpoint: (top + bottom) / 2, time: curr.time, filled: false, fillPercent: 0, timeframe });
    }
  }
  for (const fvg of fvgs) {
    const idx = candles.findIndex(c => c.time >= fvg.time);
    for (let i = idx + 1; i < candles.length; i++) {
      const c = candles[i];
      if (fvg.type === 'BULLISH' && c.low <= fvg.bottom) { fvg.filled = true; fvg.fillPercent = 100; break; }
      if (fvg.type === 'BEARISH' && c.high >= fvg.top)   { fvg.filled = true; fvg.fillPercent = 100; break; }
    }
  }
  return fvgs.slice(-30);
}

export function calcPDArray(swings: SwingPoint[], currentPrice: number): PDArray | null {
  const highs = swings.filter(s => s.type === 'HIGH').slice(-3);
  const lows  = swings.filter(s => s.type === 'LOW').slice(-3);
  if (!highs.length || !lows.length) return null;
  const high = Math.max(...highs.map(s => s.price));
  const low  = Math.min(...lows.map(s => s.price));
  const range = high - low;
  if (range <= 0) return null;
  return {
    high, low,
    premium: low + range * 0.618,
    equilibrium: low + range * 0.5,
    discount: low + range * 0.382,
    type: currentPrice > (low + range * 0.5) ? 'BEARISH' : 'BULLISH',
    strength: Math.min(100, (range / currentPrice) * 10000),
  };
}

export function pdScore(pd: PDArray, price: number): number {
  if (price >= pd.premium) return 0;
  if (price <= pd.discount) return 100;
  return ((pd.premium - price) / (pd.premium - pd.discount)) * 100;
}

export function countNearbyOBs(obs: OrderBlock[], price: number, pctRange = 1.0): { bullish: number; bearish: number } {
  const range = price * pctRange / 100;
  return {
    bullish: obs.filter(o => !o.mitigated && o.type === 'BULLISH' && Math.abs(o.top - price) < range).length,
    bearish: obs.filter(o => !o.mitigated && o.type === 'BEARISH' && Math.abs(o.bottom - price) < range).length,
  };
}

export function nearestFVG(fvgs: FairValueGap[], price: number, pctRange = 2.0): FairValueGap | null {
  const range = price * pctRange / 100;
  return fvgs.filter(f => !f.filled && Math.abs(f.midpoint - price) < range).sort((a, b) => b.time - a.time)[0] ?? null;
}
