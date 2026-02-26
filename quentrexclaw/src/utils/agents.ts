import type { Candle, AgentSignal, AgentCouncil, SetupGrade, TradeDirection, LiquidityLevel, OrderBlock, FairValueGap, PDArray, Killzone } from '../types';
import { pdScore, countNearbyOBs, nearestFVG } from './ict';

const W = { STRUCTURE: 0.25, LIQUIDITY: 0.25, ARRAY: 0.20, RISK: 0.15, EXECUTION: 0.15 };

export function runStructureAgent(candles: Candle[], structurePoints: { type: string }[], direction: 'LONG' | 'SHORT'): AgentSignal {
  const details: string[] = [];
  let score = 0;
  const recent = structurePoints.slice(-8);
  const aligned = recent.filter(sp => direction === 'LONG' ? sp.type.includes('BULL') : sp.type.includes('BEAR'));
  score += Math.min(40, aligned.length * 12);
  details.push(`${aligned.length} aligned structure points`);
  const last = recent[recent.length - 1];
  if (last) {
    const ok = direction === 'LONG' ? last.type.includes('BULL') : last.type.includes('BEAR');
    if (ok) { score += 20; details.push('Latest structure aligned'); }
    else { score -= 10; details.push('Latest structure opposed'); }
  }
  const hasCHoCH = recent.some(sp => sp.type.includes('CHoCH'));
  if (hasCHoCH) { score += 15; details.push('CHoCH confirmed'); }
  const last5 = candles.slice(-5);
  const bull5 = last5.filter(c => c.close > c.open).length;
  if (direction === 'LONG' && bull5 >= 3) { score += 10; details.push('Bullish momentum'); }
  if (direction === 'SHORT' && bull5 <= 2) { score += 10; details.push('Bearish momentum'); }
  score = Math.max(0, Math.min(100, score));
  return { agent: 'STRUCTURE', score, label: 'Structure Analyst', details, bullish: direction === 'LONG', weight: W.STRUCTURE, reasoning: `Structure ${score >= 70 ? 'STRONG' : score >= 50 ? 'MODERATE' : 'WEAK'} for ${direction}` };
}

export function runLiquidityAgent(levels: LiquidityLevel[], currentPrice: number, direction: 'LONG' | 'SHORT'): AgentSignal {
  const details: string[] = [];
  let score = 0;
  const aligned = levels.filter(l => l.status === 'SWEPT' && (direction === 'LONG' ? l.type === 'LOW' : l.type === 'HIGH')).slice(-5);
  if (aligned.length > 0) { score += Math.min(40, aligned.length * 15); details.push(`${aligned.length} aligned sweeps`); }
  const htf = aligned.filter(l => ['4h','1d','1w'].includes(l.timeframe));
  if (htf.length > 0) { score += 25; details.push(`HTF sweep confirmed`); }
  const active = levels.filter(l => l.status === 'ACTIVE');
  const nearest = active.sort((a, b) => Math.abs(a.price - currentPrice) - Math.abs(b.price - currentPrice))[0];
  if (nearest) {
    const dist = Math.abs(nearest.price - currentPrice) / currentPrice * 100;
    if (dist < 2) { score += 20; details.push(`Magnet ${dist.toFixed(1)}% away`); }
  }
  if (aligned.length === 0) { score -= 20; details.push('No aligned sweeps'); }
  score = Math.max(0, Math.min(100, score));
  return { agent: 'LIQUIDITY', score, label: 'Liquidity Detector', details, bullish: direction === 'LONG', weight: W.LIQUIDITY, reasoning: `Liquidity ${score >= 70 ? 'STRONG' : score >= 50 ? 'MODERATE' : 'WEAK'} for ${direction}` };
}

export function runArrayAgent(orderBlocks: OrderBlock[], fvgs: FairValueGap[], pdArray: PDArray | null, currentPrice: number, direction: 'LONG' | 'SHORT'): AgentSignal {
  const details: string[] = [];
  let score = 0;
  const nearby = countNearbyOBs(orderBlocks, currentPrice, 1.5);
  const rel = direction === 'LONG' ? nearby.bullish : nearby.bearish;
  if (rel > 0) { score += Math.min(30, rel * 15); details.push(`${rel} ${direction === 'LONG' ? 'Bullish' : 'Bearish'} OB nearby`); }
  const fvg = nearestFVG(fvgs, currentPrice, 2.0);
  if (fvg && !fvg.filled) {
    const ok = direction === 'LONG' ? fvg.type === 'BULLISH' : fvg.type === 'BEARISH';
    if (ok) { score += 25; details.push(`Unfilled ${fvg.type} FVG`); }
  }
  if (pdArray) {
    const pds = pdScore(pdArray, currentPrice);
    if (direction === 'LONG' && pds > 70) { score += 25; details.push('Price in Discount zone'); }
    else if (direction === 'SHORT' && pds < 30) { score += 25; details.push('Price in Premium zone'); }
    else { score += 10; details.push('Approaching PD zone'); }
  }
  score = Math.max(0, Math.min(100, score));
  return { agent: 'ARRAY', score, label: 'Array Specialist', details, bullish: direction === 'LONG', weight: W.ARRAY, reasoning: `Arrays ${score >= 70 ? 'CONFLUENT' : score >= 50 ? 'MODERATE' : 'WEAK'} for ${direction}` };
}

export function runRiskAgent(killzone: Killzone | null, balance: number, sessionTrades: number, entry: number, sl: number, tp1: number, newsInWindow: boolean): AgentSignal {
  const details: string[] = [];
  let score = 0;
  if (balance < 30) return { agent: 'RISK', score: 0, label: 'Risk Guardian', details: ['❌ Balance < $30'], bullish: false, weight: W.RISK, reasoning: 'BLOCKED' };
  if (sessionTrades >= 2) return { agent: 'RISK', score: 0, label: 'Risk Guardian', details: ['❌ Max trades reached'], bullish: false, weight: W.RISK, reasoning: 'BLOCKED' };
  if (killzone?.active) { score += 40; details.push(`${killzone.name} active`); if (killzone.name === 'NYKZ') { score += 10; details.push('NYKZ bonus'); } }
  else { score -= 30; details.push('Outside killzone'); }
  const rr = Math.abs(tp1 - entry) / Math.abs(entry - sl);
  if (rr >= 3) { score += 25; details.push(`RR ${rr.toFixed(1)}:1 excellent`); }
  else if (rr >= 2) { score += 15; details.push(`RR ${rr.toFixed(1)}:1 good`); }
  else { score -= 20; details.push(`RR ${rr.toFixed(1)}:1 below min`); }
  if (newsInWindow) { score -= 20; details.push('News window'); }
  if (sessionTrades === 0) { score += 10; details.push('First trade of session'); }
  score = Math.max(0, Math.min(100, score));
  return { agent: 'RISK', score, label: 'Risk Guardian', details, bullish: score > 50, weight: W.RISK, reasoning: `Risk ${score >= 70 ? 'CLEARED' : score >= 50 ? 'CAUTION' : 'HIGH RISK'}` };
}

export function runExecutionAgent(candles: Candle[], entry: number, sl: number, tp1: number, tp2: number, direction: 'LONG' | 'SHORT', fvgMid: number | null, _obEdge: number | null): AgentSignal {
  const details: string[] = [];
  let score = 0;
  if (fvgMid !== null) {
    const d = Math.abs(entry - fvgMid) / entry * 100;
    if (d < 0.1) { score += 30; details.push('Entry AT FVG 50%'); }
    else if (d < 0.3) { score += 20; details.push('Entry near FVG 50%'); }
    else { score += 10; details.push('Entry within FVG'); }
  }
  const slPct = Math.abs(entry - sl) / entry * 100;
  if (slPct >= 0.5 && slPct <= 1.5) { score += 20; details.push(`SL ideal (${slPct.toFixed(2)}%)`); }
  else if (slPct < 0.3) { score -= 15; details.push('SL too tight'); }
  const rr1 = Math.abs(tp1 - entry) / Math.abs(entry - sl);
  const rr2 = Math.abs(tp2 - entry) / Math.abs(entry - sl);
  if (rr1 >= 2) { score += 20; details.push(`TP1 RR ${rr1.toFixed(1)}:1`); }
  if (rr2 >= 3) { score += 15; details.push(`TP2 RR ${rr2.toFixed(1)}:1`); }
  const last3 = candles.slice(-3);
  const mom = last3.filter(c => direction === 'LONG' ? c.close > c.open : c.close < c.open).length;
  if (mom >= 2) { score += 15; details.push(`Momentum ${mom}/3`); }
  score = Math.max(0, Math.min(100, score));
  return { agent: 'EXECUTION', score, label: 'Execution Optimizer', details, bullish: direction === 'LONG', weight: W.EXECUTION, reasoning: `Entry ${score >= 70 ? 'OPTIMAL' : score >= 50 ? 'OK' : 'SUBOPTIMAL'}` };
}

export function runCouncil(agents: AgentSignal[]): AgentCouncil {
  const totalW = agents.reduce((s, a) => s + a.weight, 0);
  const consensusScore = Math.round(agents.reduce((s, a) => s + a.score * a.weight, 0) / totalW);
  const grade: SetupGrade = consensusScore >= 90 ? 'A+' : consensusScore >= 80 ? 'A' : consensusScore >= 65 ? 'B' : 'C';
  const bullW = agents.filter(a => a.bullish).reduce((s, a) => s + a.weight, 0);
  const direction: TradeDirection | null = bullW > 0.6 ? 'LONG' : bullW < 0.4 ? 'SHORT' : null;
  return { agents, consensusScore, grade, direction, timestamp: Date.now() };
}

export function gradeColor(grade: SetupGrade): string {
  return grade === 'A+' ? '#00ff41' : grade === 'A' ? '#00cfff' : '#555';
}
export function scoreColor(score: number): string {
  return score >= 80 ? '#00ff41' : score >= 65 ? '#00cfff' : score >= 50 ? '#ff9500' : '#ff0055';
}
