export interface Candle { time: number; open: number; high: number; low: number; close: number; volume: number; }
export type Timeframe = '1m' | '3m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d' | '1w';
export interface OrderBookLevel { price: number; qty: number; }
export interface OrderBook { bids: OrderBookLevel[]; asks: OrderBookLevel[]; timestamp: number; }
export interface Ticker {
  symbol: string; price: number; change24h: number; vol24h: number;
  high24h: number; low24h: number; markPrice: number;
  openInterest: number; fundingRate: number; nextFundingTime: number;
}
export type SwingType = 'HIGH' | 'LOW';
export type StructureType = 'BOS_BULL' | 'BOS_BEAR' | 'CHoCH_BULL' | 'CHoCH_BEAR';
export type SweepStatus = 'ACTIVE' | 'SWEPT';
export interface SwingPoint { index: number; time: number; price: number; type: SwingType; }
export interface StructurePoint { time: number; price: number; type: StructureType; confirmed: boolean; candle: Candle; }
export interface LiquidityLevel {
  id: string; price: number; time: number; type: SwingType; status: SweepStatus;
  sweepTime?: number; sweepCandle?: Candle; strength: number; timeframe: Timeframe;
}
export interface OrderBlock {
  id: string; type: 'BULLISH' | 'BEARISH'; top: number; bottom: number; time: number;
  mitigated: boolean; mitigationTime?: number; volume: number; strength: number; timeframe: Timeframe;
}
export interface FairValueGap {
  id: string; type: 'BULLISH' | 'BEARISH'; top: number; bottom: number;
  time: number; midpoint: number; filled: boolean; fillPercent: number; timeframe: Timeframe;
}
export interface PDArray {
  premium: number; equilibrium: number; discount: number;
  high: number; low: number; type: 'BULLISH' | 'BEARISH'; strength: number;
}
export type KillzoneName = 'AKZ' | 'LKZ' | 'NYKZ' | 'IDLE';
export interface Killzone {
  name: KillzoneName; label: string; startH: number; startM: number;
  endH: number; endM: number; color: string; active: boolean; minutesRemaining?: number;
}
export type AgentName = 'STRUCTURE' | 'LIQUIDITY' | 'ARRAY' | 'RISK' | 'EXECUTION';
export interface AgentSignal {
  agent: AgentName; score: number; label: string; details: string[];
  bullish: boolean; weight: number; reasoning: string;
}
export type SetupGrade = 'A+' | 'A' | 'B' | 'C' | 'NONE';
export type SetupType = 'LIQUIDITY_SWEEP_FVG' | 'BREAKER_BLOCK' | 'TREND_CONTINUATION' | 'BPR' | 'OB_RETEST';
export type TradeDirection = 'LONG' | 'SHORT';
export interface AgentCouncil {
  agents: AgentSignal[]; consensusScore: number; grade: SetupGrade;
  direction: TradeDirection | null; timestamp: number;
}
export interface Trade {
  id: string; timestamp: number; pair: string; timeframe: Timeframe;
  direction: TradeDirection; setupType: SetupType; grade: SetupGrade;
  entry: number; stopLoss: number; tp1: number; tp2: number; rr: number;
  riskPercent: number; killzone: KillzoneName; council: AgentCouncil;
  notes: string; status: string;
  executedAt: number; executedPrice: number; positionSize: number;
  pnl?: number; pnlPercent?: number; mode: 'SIMULATE' | 'REAL';
}
