/**
 * QuentrexClaw v5.1 — Zero-cost ICT/SMC Trading System
 * Real-time Binance Futures WebSocket + 5-agent rule-based council
 * Browser-only · No backend · Free tier APIs
 */

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import type { Candle, Trade, SetupGrade, AgentName, Timeframe } from './types';
import { useMarketData } from './hooks/useMarketData';
import { useKillzone } from './hooks/useKillzone';
import { detectSwings, detectMarketStructure, detectOrderBlocks, detectFVGs, calcPDArray } from './utils/ict';
import { detectLiquiditySweeps, detectSweepFVGSetups } from './utils/liquidity';
import {
  runStructureAgent, runLiquidityAgent, runArrayAgent,
  runRiskAgent, runExecutionAgent, runCouncil,
  gradeColor, scoreColor,
} from './utils/agents';

// ─── PAIRS ────────────────────────────────────────────────────────────────────
const PAIRS = [
  { symbol: 'SOLUSDT',  label: 'SOL',  color: '#9945ff' },
  { symbol: 'BTCUSDT',  label: 'BTC',  color: '#f7931a' },
  { symbol: 'ETHUSDT',  label: 'ETH',  color: '#627eea' },
  { symbol: 'DOGEUSDT', label: 'DOGE', color: '#c3a634' },
  { symbol: 'XRPUSDT',  label: 'XRP',  color: '#00aae4' },
  { symbol: 'BNBUSDT',  label: 'BNB',  color: '#f3ba2f' },
  { symbol: 'HYPEUSDT', label: 'HYPE', color: '#00ff41' },
  { symbol: 'SUIUSDT',  label: 'SUI',  color: '#4da2ff' },
  { symbol: 'AVAXUSDT', label: 'AVAX', color: '#e84142' },
  { symbol: 'LINKUSDT', label: 'LINK', color: '#2a5ada' },
  { symbol: 'ADAUSDT',  label: 'ADA',  color: '#0099ff' },
  { symbol: 'LTCUSDT',  label: 'LTC',  color: '#a8a8a8' },
  { symbol: 'WIFUSDT',  label: 'WIF',  color: '#ff8c42' },
  { symbol: 'PEPEUSDT', label: 'PEPE', color: '#4caf50' },
  { symbol: 'DOTUSDT',  label: 'DOT',  color: '#e6007a' },
];

const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '1h', '4h'];
const TABS = ['DASHBOARD', 'SIGNAL', 'AGENTS', 'JOURNAL', 'TERMINAL'] as const;
type TabName = typeof TABS[number];

// ─── AGENT COLORS / ICONS ─────────────────────────────────────────────────────
const AGENT_COLORS: Record<AgentName, string> = {
  STRUCTURE: '#00ff41', LIQUIDITY: '#00cfff', ARRAY: '#9945ff',
  RISK: '#ff9500', EXECUTION: '#ff0055',
};
const AGENT_ICONS: Record<AgentName, string> = {
  STRUCTURE: '⬡', LIQUIDITY: '◈', ARRAY: '◉', RISK: '⬢', EXECUTION: '▶',
};

// ─── FORMAT HELPERS ───────────────────────────────────────────────────────────
const fp = (v: number | undefined | null): string => {
  if (v == null || isNaN(v)) return '—';
  if (v >= 10000) return v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (v >= 100)   return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (v >= 1)     return v.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  if (v >= 0.01)  return v.toFixed(5);
  return v.toFixed(8);
};
const fv = (v: number | undefined) => !v ? '—' : v >= 1000 ? `$${(v/1000).toFixed(1)}B` : `$${v.toFixed(0)}M`;

// ─── SPARKLINE ────────────────────────────────────────────────────────────────
function Sparkline({ data, color, height = 48 }: { data: number[]; color: string; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current; if (!c || data.length < 2) return;
    const ctx = c.getContext('2d')!;
    const W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    const min = Math.min(...data), max = Math.max(...data), r = max - min || 1;
    const pts: [number, number][] = data.map((v, i) => [
      (i / (data.length - 1)) * W,
      H - ((v - min) / r) * H * 0.8 - H * 0.1,
    ]);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, color + '30'); g.addColorStop(1, color + '00');
    ctx.beginPath();
    pts.forEach(([x, y], i) => i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y));
    ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fillStyle = g; ctx.fill();
    ctx.beginPath();
    pts.forEach(([x, y], i) => i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y));
    ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.stroke();
    const [lx, ly] = pts[pts.length - 1];
    ctx.beginPath(); ctx.arc(lx, ly, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 6; ctx.fill();
  }, [data, color]);
  return <canvas ref={ref} width={220} height={height} style={{ width: '100%', height }} />;
}

// ─── AGENT SCORE BAR ──────────────────────────────────────────────────────────
function AgentBar({ name, score, details, reasoning }: {
  name: AgentName; score: number; details: string[]; reasoning: string;
}) {
  const [open, setOpen] = useState(false);
  const c = AGENT_COLORS[name];
  return (
    <div style={{ marginBottom: 10, cursor: 'pointer' }} onClick={() => setOpen(o => !o)}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 }}>
        <span style={{ fontSize: 10, color: c, fontFamily: 'Share Tech Mono,monospace', letterSpacing: 1 }}>
          {AGENT_ICONS[name]} {name}
        </span>
        <span style={{ fontFamily: 'Orbitron,monospace', fontSize: 12, fontWeight: 700, color: scoreColor(score) }}>{score}</span>
      </div>
      <div style={{ height: 4, background: '#0d0d14', borderRadius: 2, overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${score}%`, background: c, boxShadow: `0 0 5px ${c}`, transition: 'width 1s ease', borderRadius: 2 }} />
      </div>
      {open && (
        <div style={{ marginTop: 5, padding: '5px 8px', background: 'rgba(0,0,0,0.5)', borderRadius: 2, borderLeft: `2px solid ${c}33` }}>
          <div style={{ fontSize: 9, color: '#3a6a3a', marginBottom: 3 }}>{reasoning}</div>
          {details.map((d, i) => (
            <div key={i} style={{ fontSize: 9, color: '#2a5a2a', marginBottom: 1 }}>· {d}</div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── GRADE BADGE ──────────────────────────────────────────────────────────────
function GradeBadge({ grade }: { grade: SetupGrade }) {
  const c = gradeColor(grade);
  return (
    <span style={{
      fontFamily: 'Orbitron,monospace', fontWeight: 900, fontSize: 18, padding: '3px 12px', borderRadius: 3,
      background: grade === 'A+' ? 'rgba(0,255,65,0.1)' : grade === 'A' ? 'rgba(0,207,255,0.1)' : 'rgba(40,40,40,0.6)',
      color: c, border: `1px solid ${c}44`,
      textShadow: grade === 'A+' ? `0 0 12px ${c}` : 'none',
    }}>{grade}</span>
  );
}

// ─── MAIN APP ──────────────────────────────────────────────────────────────────
export default function App() {
  const [pair, setPair]         = useState('SOLUSDT');
  const [tf, setTf]             = useState<Timeframe>('15m');
  const [tab, setTab]           = useState<TabName>('DASHBOARD');
  const [execMode, setExecMode] = useState<'SIMULATE' | 'REAL'>('SIMULATE');
  const [balance]               = useState(1000);
  const [trades, setTrades]     = useState<Trade[]>([]);
  const [logs, setLogs]         = useState<string[]>([
    '[SYSTEM] QuentrexClaw v5.1 online.',
    '[ICT] 5-agent rule-based council loaded.',
    '[WS] Connecting to Binance Futures...',
  ]);
  const [confirmText, setConfirmText] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);
  const [priceDir, setPriceDir] = useState<'up' | 'down' | null>(null);
  const prevPriceRef = useRef<number | null>(null);

  const pairInfo = PAIRS.find(p => p.symbol === pair)!;
  const { killzone, mmtStr, mmtDate, nextKZ } = useKillzone();
  const { candles, ticker, orderBook, connected, loading, error, refresh } = useMarketData(pair, tf);

  // ── ICT Analysis ──
  const analysis = useMemo(() => {
    if (candles.length < 50) return null;
    const swings    = detectSwings(candles, 5, 5);
    const structure = detectMarketStructure(candles, swings);
    const obs       = detectOrderBlocks(candles, structure, tf);
    const fvgs      = detectFVGs(candles, tf);
    const pdArray   = calcPDArray(swings, candles[candles.length - 1].close);
    const levels    = detectLiquiditySweeps(candles, tf, 5, 5);
    const setups    = detectSweepFVGSetups(candles, levels, 0.03);
    return { swings, structure, obs, fvgs, pdArray, levels, setups };
  }, [candles.length > 0 ? Math.floor(candles[candles.length - 1].time / 30000) : 0, tf]);

  // ── Council ──
  const council = useMemo(() => {
    if (!analysis || !ticker?.price) return null;
    const price = ticker.price;
    const setup = analysis.setups[0];
    const dir   = setup?.direction ?? ((ticker.change24h ?? 0) >= 0 ? 'LONG' : 'SHORT') as 'LONG' | 'SHORT';
    const atr   = price * 0.007;
    const entry = setup?.fvgEntry ?? price;
    const sl    = setup?.stopLoss ?? (dir === 'LONG' ? price - atr * 1.3 : price + atr * 1.3);
    const tp1   = dir === 'LONG' ? entry + atr * 2.5 : entry - atr * 2.5;
    const tp2   = dir === 'LONG' ? entry + atr * 5.0 : entry - atr * 5.0;
    const sessionTrades = trades.filter(t => {
      const d = new Date(t.executedAt), now = new Date();
      return d.toDateString() === now.toDateString();
    }).length;
    const agents = [
      runStructureAgent(candles, analysis.structure, dir),
      runLiquidityAgent(analysis.levels, price, dir),
      runArrayAgent(analysis.obs, analysis.fvgs, analysis.pdArray, price, dir),
      runRiskAgent(killzone, balance, sessionTrades, entry, sl, tp1, false),
      runExecutionAgent(candles, entry, sl, tp1, tp2, dir, setup?.fvgEntry ?? null, null),
    ];
    const c = runCouncil(agents);
    return { council: c, entry, sl, tp1, tp2, dir, rr: Math.abs(tp1 - entry) / Math.abs(entry - sl) };
  }, [analysis, ticker?.price, killzone?.name, trades.length]);

  const addLog = useCallback((msg: string) => {
    const ts = new Date().toLocaleTimeString('en-US', { hour12: false });
    setLogs(l => [`[${ts}] ${msg}`, ...l.slice(0, 99)]);
  }, []);

  // Price flash
  useEffect(() => {
    const p = ticker?.price;
    if (!p) return;
    if (prevPriceRef.current !== null && p !== prevPriceRef.current) {
      setPriceDir(p > prevPriceRef.current ? 'up' : 'down');
      setTimeout(() => setPriceDir(null), 350);
    }
    prevPriceRef.current = p;
  }, [ticker?.price]);

  useEffect(() => {
    if (connected) addLog(`[WS] ✅ Binance Futures LIVE — ${pair} ${tf}`);
  }, [connected, pair, tf]);

  function executeTrade() {
    if (!council || !ticker?.price) return;
    if (execMode === 'REAL' && confirmText !== 'CONFIRM + EXECUTE REAL') { setShowConfirm(true); return; }
    setShowConfirm(false); setConfirmText('');
    if (balance < 30) { addLog('[RISK] ❌ Balance < $30 — PAUSED'); return; }
    const { entry, sl, tp1, tp2, dir, rr } = council;
    const t: Trade = {
      id: `trade_${Date.now()}`,
      timestamp: Date.now(),
      pair, timeframe: tf, direction: dir,
      setupType: 'LIQUIDITY_SWEEP_FVG',
      grade: council.council.grade,
      entry, stopLoss: sl, tp1, tp2,
      rr: parseFloat(rr.toFixed(2)),
      riskPercent: 0.5,
      killzone: killzone?.name ?? 'IDLE',
      council: council.council,
      notes: `${execMode} | ${pair} ${tf} | Score:${council.council.consensusScore}`,
      status: 'ACTIVE',
      executedAt: Date.now(),
      executedPrice: ticker.price,
      positionSize: (balance * 0.005) / Math.abs(entry - sl),
      mode: execMode,
    };
    setTrades(tr => [t, ...tr]);
    addLog(`[${execMode}] ${dir} ${pair} @ ${fp(entry)} | ${council.council.grade} | RR:${rr.toFixed(1)}:1`);
  }

  // ── Theme ──
  const C = {
    bg: '#0a0a0f', surface: 'rgba(0,255,65,0.025)', border: 'rgba(0,255,65,0.1)',
    green: '#00ff41', blue: '#00cfff', red: '#ff0055', orange: '#ff9500', dim: '#2a5a2a',
  };

  return (
    <div style={{ minHeight: '100vh', background: C.bg, color: '#8ab88a', fontFamily: 'Share Tech Mono,monospace' }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Orbitron:wght@400;700;900&family=JetBrains+Mono:wght@400;700&family=Share+Tech+Mono&display=swap');
        *{box-sizing:border-box}
        .glow{text-shadow:0 0 8px currentColor}
        .card{background:${C.surface};border:1px solid ${C.border};border-radius:4px;padding:12px}
        .btn{cursor:pointer;background:transparent;border:1px solid transparent;border-radius:3px;font-family:'Share Tech Mono',monospace;transition:all .12s;color:${C.dim}}
        .btn:hover{filter:brightness(1.4)}
        .blink{animation:blink 1s step-end infinite}@keyframes blink{50%{opacity:0}}
        .pulse{animation:pulse 2s ease infinite}@keyframes pulse{0%,100%{opacity:1}50%{opacity:0.3}}
        .slide{animation:slide .2s ease}@keyframes slide{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:translateY(0)}}
        .fup{animation:fup .35s ease}@keyframes fup{0%{color:#00ff41;text-shadow:0 0 16px #00ff41}100%{}}
        .fdn{animation:fdn .35s ease}@keyframes fdn{0%{color:#ff0055;text-shadow:0 0 16px #ff0055}100%{}}
        .scan{position:fixed;inset:0;pointer-events:none;z-index:9999;background:repeating-linear-gradient(transparent,transparent 3px,rgba(0,0,0,0.018) 3px,rgba(0,0,0,0.018) 4px)}
        table{width:100%;border-collapse:collapse}
        th,td{padding:5px 8px;font-size:10px;border-bottom:1px solid rgba(0,255,65,0.05);text-align:left;font-family:'JetBrains Mono',monospace}
        th{color:#1a4a1a;font-weight:400;letter-spacing:1px}
        input{background:rgba(0,255,65,0.05);border:1px solid rgba(0,255,65,0.15);border-radius:3px;color:#00ff41;font-family:'Share Tech Mono',monospace;padding:6px 10px;font-size:11px;outline:none;width:100%}
      `}</style>
      <div className="scan" />

      {/* HEADER */}
      <header style={{ position:'sticky', top:0, zIndex:200, background:'rgba(10,10,15,0.97)', borderBottom:`1px solid ${C.border}`, padding:'7px 16px', display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, backdropFilter:'blur(16px)', flexWrap:'wrap' }}>
        <div style={{ display:'flex', alignItems:'center', gap:12 }}>
          <span style={{ fontFamily:'Orbitron,monospace', fontWeight:900, fontSize:17, color:C.green }} className="glow">
            QUENTREX<span style={{ color:C.red }}>CLAW</span>
            <span style={{ fontSize:9, color:C.dim, fontWeight:400 }}> v5.1</span>
          </span>
        </div>
        <div style={{ display:'flex', alignItems:'center', gap:18, flexWrap:'wrap' }}>
          <div style={{ display:'flex', alignItems:'center', gap:5 }}>
            <div style={{ width:7, height:7, borderRadius:'50%', background:connected?C.green:C.red, boxShadow:connected?`0 0 7px ${C.green}`:'none' }} className={connected?'':'pulse'} />
            <span style={{ fontSize:9, color:connected?C.green:C.red }}>{connected ? 'BINANCE-F LIVE' : loading ? 'LOADING...' : 'RECONNECTING'}</span>
          </div>
          {killzone
            ? <div style={{ display:'flex', alignItems:'center', gap:5 }}>
                <div className="blink" style={{ width:7, height:7, borderRadius:'50%', background:killzone.color, boxShadow:`0 0 7px ${killzone.color}` }} />
                <span style={{ fontFamily:'Orbitron,monospace', fontSize:12, fontWeight:700, color:killzone.color }} className="glow">{killzone.name}</span>
                <span style={{ fontSize:9, color:C.dim }}>{killzone.minutesRemaining}m</span>
              </div>
            : <span style={{ fontSize:9, color:'#333' }} className="pulse">NO KZ · {nextKZ.name} in {Math.round(nextKZ.minsUntil/60)}h</span>
          }
          <div>
            <div style={{ fontFamily:'Orbitron,monospace', fontSize:14, fontWeight:700, color:C.green }}>{mmtStr}</div>
            <div style={{ fontSize:8, color:C.dim }}>MMT UTC+6:30 · {mmtDate}</div>
          </div>
        </div>
      </header>

      {/* PAIR STRIP */}
      <div style={{ overflowX:'auto', display:'flex', gap:5, padding:'5px 16px', background:'rgba(0,0,0,0.6)', borderBottom:`1px solid ${C.border}22`, scrollbarWidth:'none' }}>
        {PAIRS.map(p => (
          <button key={p.symbol} className="btn" onClick={() => setPair(p.symbol)} style={{
            flexShrink:0, padding:'3px 8px', minWidth:60, borderRadius:3,
            background: pair===p.symbol ? p.color+'12' : 'transparent',
            border: pair===p.symbol ? `1px solid ${p.color}55` : `1px solid ${C.border}22`,
            color: pair===p.symbol ? p.color : C.dim,
          }}>
            <div style={{ fontSize:9, fontWeight:700 }}>{p.label}</div>
          </button>
        ))}
      </div>

      {/* NAV + TF */}
      <nav style={{ display:'flex', gap:2, padding:'5px 16px', background:'rgba(0,0,0,0.4)', borderBottom:`1px solid ${C.border}11`, alignItems:'center', flexWrap:'wrap' }}>
        {TABS.map(t => (
          <button key={t} className="btn" onClick={() => setTab(t)} style={{
            padding:'4px 12px', fontFamily:'Orbitron,monospace', fontSize:9, letterSpacing:1,
            background: tab===t ? 'rgba(0,255,65,0.08)' : 'transparent',
            color: tab===t ? C.green : C.dim,
            border: tab===t ? `1px solid ${C.green}33` : '1px solid transparent',
          }}>{t}</button>
        ))}
        <div style={{ flex:1 }} />
        {TIMEFRAMES.map(t => (
          <button key={t} className="btn" onClick={() => setTf(t)} style={{
            padding:'3px 8px', fontSize:9, fontFamily:'Orbitron,monospace',
            color: tf===t ? C.blue : C.dim,
            border: tf===t ? `1px solid ${C.blue}44` : `1px solid ${C.border}22`,
            background: tf===t ? 'rgba(0,207,255,0.08)' : 'transparent',
          }}>{t}</button>
        ))}
        <div style={{ width:1, height:12, background:C.border, margin:'0 6px' }} />
        <span style={{ fontSize:9, color:C.dim }}>BAL:</span>
        <span style={{ fontFamily:'Orbitron,monospace', fontSize:11, color:C.green, marginLeft:4 }}>${balance}</span>
      </nav>

      {error && <div style={{ padding:'3px 16px', background:'rgba(255,0,85,0.1)', borderBottom:`1px solid ${C.red}33`, fontSize:9, color:C.red }}>⚠ {error} <button className="btn" onClick={refresh} style={{ color:C.orange, fontSize:9 }}>retry</button></div>}

      <main style={{ padding:'10px 16px' }}>

        {/* ═══ DASHBOARD ═══ */}
        {tab === 'DASHBOARD' && (
          <div className="slide" style={{ display:'flex', flexDirection:'column', gap:9 }}>
            <div style={{ display:'flex', gap:9, flexWrap:'wrap' }}>

              {/* Price card */}
              <div className="card" style={{ flex:'2 1 250px', border:`1px solid ${pairInfo.color}44`, background:`${pairInfo.color}09` }}>
                <div style={{ fontSize:9, color:C.dim, letterSpacing:2, marginBottom:6 }}>◈ {pair} · {tf} · BINANCE FUTURES LIVE</div>
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start' }}>
                  <div>
                    <div className={priceDir==='up'?'fup':priceDir==='down'?'fdn':''} style={{ fontFamily:'Orbitron,monospace', fontSize:28, fontWeight:900, color:pairInfo.color, textShadow:`0 0 14px ${pairInfo.color}44` }}>
                      {loading ? <span className="pulse" style={{ color:'#222' }}>———</span> : fp(ticker?.price)}
                    </div>
                    <div style={{ fontSize:9, color:C.dim, marginTop:2 }}>USDT PERPETUAL</div>
                  </div>
                  <div style={{ textAlign:'right' }}>
                    <div style={{ fontFamily:'Orbitron,monospace', fontSize:16, fontWeight:700, color:(ticker?.change24h??0)>=0?C.green:C.red }}>
                      {ticker?.change24h!=null?`${ticker.change24h>=0?'▲':'▼'}${Math.abs(ticker.change24h).toFixed(2)}%`:'—'}
                    </div>
                    <div style={{ fontSize:9, color:'#5a8', marginTop:4, fontFamily:'JetBrains Mono,monospace' }}>H {fp(ticker?.high24h)}</div>
                    <div style={{ fontSize:9, color:'#5a8', fontFamily:'JetBrains Mono,monospace' }}>L {fp(ticker?.low24h)}</div>
                  </div>
                </div>
                <div style={{ marginTop:8 }}>
                  <Sparkline data={candles.slice(-60).map(c=>c.close)} color={pairInfo.color} height={48}/>
                </div>
                <div style={{ display:'flex', gap:18, marginTop:8, flexWrap:'wrap' }}>
                  {[
                    ['VOL 24H', fv(ticker?.vol24h), C.blue],
                    ['FUNDING', ticker?.fundingRate!=null?`${ticker.fundingRate>=0?'+':''}${ticker.fundingRate.toFixed(4)}%`:'—', (ticker?.fundingRate??0)>0?C.orange:C.blue],
                    ['MARK', fp(ticker?.markPrice), '#f7931a'],
                    ['CANDLES', candles.length.toString(), C.dim],
                  ].map(([l,v,c])=>(
                    <div key={l as string}>
                      <div style={{ fontSize:8, color:C.dim }}>{l}</div>
                      <div style={{ fontSize:11, color:c as string, fontFamily:'JetBrains Mono,monospace' }}>{v}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Council snapshot */}
              <div className="card" style={{ flex:'1 1 150px', display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center' }}>
                <div style={{ fontSize:9, color:C.dim, letterSpacing:2, marginBottom:12 }}>◈ COUNCIL</div>
                {council ? (
                  <>
                    <GradeBadge grade={council.council.grade} />
                    <div style={{ fontFamily:'Orbitron,monospace', fontSize:26, fontWeight:900, color:scoreColor(council.council.consensusScore), marginTop:8 }}>{council.council.consensusScore}</div>
                    <div style={{ fontSize:8, color:C.dim }}>consensus score</div>
                    <div style={{ marginTop:8, padding:'2px 12px', borderRadius:2, fontFamily:'Orbitron,monospace', fontSize:12, fontWeight:700, color:council.dir==='LONG'?C.green:C.red, background:council.dir==='LONG'?'rgba(0,255,65,0.1)':'rgba(255,0,85,0.1)' }}>
                      {council.dir}
                    </div>
                    <div style={{ marginTop:6, fontSize:9, color:killzone?killzone.color:'#333' }}>
                      {killzone?`⏰ ${killzone.name}`:'⚠ NO KZ'}
                    </div>
                  </>
                ) : <div className="pulse" style={{ color:'#1a4a1a', fontSize:11 }}>Analyzing...</div>}
              </div>

              {/* ICT stats */}
              <div className="card" style={{ flex:'1 1 160px' }}>
                <div style={{ fontSize:9, color:C.dim, letterSpacing:2, marginBottom:8 }}>◈ ICT ANALYSIS</div>
                {analysis ? (
                  [
                    ['Swing Points', analysis.swings.length, C.green],
                    ['Structure Pts', analysis.structure.length, C.green],
                    ['Active OBs', analysis.obs.filter(o=>!o.mitigated).length, '#9945ff'],
                    ['Open FVGs', analysis.fvgs.filter(f=>!f.filled).length, C.blue],
                    ['Liq Levels', analysis.levels.filter(l=>l.status==='ACTIVE').length, C.orange],
                    ['A+/A Setups', analysis.setups.filter(s=>s.quality>=70).length, C.green],
                  ].map(([l,v,c])=>(
                    <div key={l as string} style={{ display:'flex', justifyContent:'space-between', padding:'4px 0', borderBottom:`1px solid ${C.border}33` }}>
                      <span style={{ fontSize:10, color:C.dim }}>{l}</span>
                      <span style={{ fontFamily:'Orbitron,monospace', fontSize:11, color:c as string, fontWeight:700 }}>{v}</span>
                    </div>
                  ))
                ) : <div className="pulse" style={{ color:'#1a4a1a', fontSize:11 }}>Loading {candles.length} candles...</div>}
              </div>
            </div>

            {/* Orderbook */}
            {orderBook && (
              <div className="card" style={{ maxWidth:300 }}>
                <div style={{ fontSize:9, color:C.dim, letterSpacing:2, marginBottom:8 }}>◈ LIVE ORDERBOOK</div>
                {orderBook.asks.slice().reverse().map((l,i)=>{
                  const max=Math.max(...orderBook.asks.map(x=>x.qty));
                  return <div key={i} style={{ display:'flex', gap:8, marginBottom:1, position:'relative', overflow:'hidden' }}>
                    <div style={{ position:'absolute', right:0, top:0, bottom:0, width:`${l.qty/max*100}%`, background:'rgba(255,0,85,0.08)' }}/>
                    <span style={{ fontFamily:'JetBrains Mono,monospace', fontSize:10, color:C.red, width:90, zIndex:1 }}>{fp(l.price)}</span>
                    <span style={{ fontSize:10, color:C.dim, textAlign:'right', flex:1, zIndex:1 }}>{l.qty.toFixed(2)}</span>
                  </div>;
                })}
                <div style={{ textAlign:'center', padding:'3px 0', fontFamily:'Orbitron,monospace', fontSize:12, color:pairInfo.color, background:'rgba(0,0,0,0.4)', margin:'3px 0', borderRadius:2 }}>
                  {fp(ticker?.price)} USDT
                </div>
                {orderBook.bids.map((l,i)=>{
                  const max=Math.max(...orderBook.bids.map(x=>x.qty));
                  return <div key={i} style={{ display:'flex', gap:8, marginBottom:1, position:'relative', overflow:'hidden' }}>
                    <div style={{ position:'absolute', right:0, top:0, bottom:0, width:`${l.qty/max*100}%`, background:'rgba(0,255,65,0.07)' }}/>
                    <span style={{ fontFamily:'JetBrains Mono,monospace', fontSize:10, color:C.green, width:90, zIndex:1 }}>{fp(l.price)}</span>
                    <span style={{ fontSize:10, color:C.dim, textAlign:'right', flex:1, zIndex:1 }}>{l.qty.toFixed(2)}</span>
                  </div>;
                })}
              </div>
            )}
          </div>
        )}

        {/* ═══ SIGNAL ═══ */}
        {tab === 'SIGNAL' && (
          <div className="slide" style={{ display:'flex', flexDirection:'column', gap:9 }}>
            {!ticker?.price ? (
              <div className="pulse" style={{ textAlign:'center', padding:'50px', color:'#1a4a1a' }}>Connecting to Binance Futures...</div>
            ) : !council ? (
              <div className="pulse" style={{ textAlign:'center', padding:'40px', color:'#1a4a1a' }}>Running ICT analysis on {candles.length} candles...</div>
            ) : (
              <>
                <div className="card" style={{ border:`1px solid ${gradeColor(council.council.grade)}44`, boxShadow:council.council.grade==='A+'?`0 0 20px ${C.green}09`:'none' }}>
                  <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:12 }}>
                    <span style={{ fontFamily:'Orbitron,monospace', fontSize:13, fontWeight:700, color:C.green }}>6-LINE SETUP · {pair} {tf}</span>
                    <div style={{ display:'flex', alignItems:'center', gap:9 }}>
                      <span style={{ fontFamily:'Orbitron,monospace', fontSize:16, color:pairInfo.color }}>{fp(ticker.price)}</span>
                      <GradeBadge grade={council.council.grade} />
                    </div>
                  </div>

                  {([
                    ['① PAIR',      pair,                                                                         '#00cfff'],
                    ['② DIRECTION', council.dir,                                                                  council.dir==='LONG'?C.green:C.red],
                    ['③ ENTRY',     `${fp(council.entry)} USDT ← LIVE`,                                          '#fff'],
                    ['④ STOP LOSS', `${fp(council.sl)} USDT (${(Math.abs(council.sl-council.entry)/council.entry*100).toFixed(2)}%)`, C.red],
                    ['⑤ TP1 / TP2', `${fp(council.tp1)} / ${fp(council.tp2)}`,                                   C.green],
                    ['⑥ RR · RISK', `${council.rr.toFixed(1)}:1 · 0.5% balance`,                                C.orange],
                  ] as [string, string, string][]).map(([l,v,c]) => (
                    <div key={l} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'7px 0', borderBottom:`1px solid ${C.border}33` }}>
                      <span style={{ fontSize:10, color:C.dim, width:120, flexShrink:0 }}>{l}</span>
                      <span style={{ fontFamily:'JetBrains Mono,monospace', fontSize:12, color:c, fontWeight:700 }}>{v}</span>
                    </div>
                  ))}

                  <div style={{ display:'flex', gap:6, flexWrap:'wrap', marginTop:10 }}>
                    {council.council.agents.map(a => (
                      <div key={a.agent} style={{
                        padding:'3px 8px', borderRadius:2, fontSize:9,
                        background: a.score>=65?'rgba(0,255,65,0.07)':'rgba(255,0,85,0.06)',
                        color: a.score>=65?C.green:C.red, border:`1px solid ${a.score>=65?C.green:C.red}22`,
                      }}>{AGENT_ICONS[a.agent]} {a.agent} {a.score}</div>
                    ))}
                  </div>
                </div>

                <div style={{ display:'flex', gap:7, flexWrap:'wrap', alignItems:'center' }}>
                  {(['SIMULATE','REAL'] as const).map(m => (
                    <button key={m} className="btn" onClick={() => setExecMode(m)} style={{
                      padding:'7px 16px', fontFamily:'Orbitron,monospace', fontSize:10,
                      background: execMode===m?(m==='REAL'?'rgba(255,0,85,0.12)':'rgba(0,207,255,0.08)'):'transparent',
                      color: execMode===m?(m==='REAL'?C.red:C.blue):C.dim,
                      border: execMode===m?`1px solid ${m==='REAL'?C.red:C.blue}44`:`1px solid ${C.border}`,
                    }}>{m}</button>
                  ))}
                  {(council.council.grade==='A+'||council.council.grade==='A')
                    ? <button className="btn" onClick={executeTrade} style={{
                        padding:'9px 24px', fontFamily:'Orbitron,monospace', fontSize:12, fontWeight:700,
                        background: execMode==='REAL'?'rgba(255,0,85,0.15)':'rgba(0,255,65,0.1)',
                        color: execMode==='REAL'?C.red:C.green,
                        border: `1px solid ${execMode==='REAL'?C.red:C.green}`,
                        boxShadow: `0 0 12px ${execMode==='REAL'?C.red:C.green}18`,
                      }}>⚡ {execMode==='REAL'?'EXECUTE REAL':'SIMULATE TRADE'}</button>
                    : <div style={{ padding:'9px 16px', border:'1px solid #222', borderRadius:3, color:'#333', fontSize:11 }}>⛔ {council.council.grade} — wait for A/A+</div>
                  }
                </div>

                {showConfirm && (
                  <div style={{ padding:12, border:`1px solid ${C.red}`, borderRadius:3, background:'rgba(255,0,85,0.07)' }}>
                    <div style={{ fontSize:11, color:C.red, marginBottom:8 }}>⚠ TYPE EXACT PHRASE TO CONFIRM:</div>
                    <input value={confirmText} onChange={e=>setConfirmText(e.target.value)} placeholder="CONFIRM + EXECUTE REAL" onKeyDown={e=>e.key==='Enter'&&executeTrade()} autoFocus />
                    <div style={{ display:'flex', gap:7, marginTop:7 }}>
                      <button className="btn" onClick={executeTrade} style={{ padding:'5px 14px', background:'rgba(255,0,85,0.2)', color:C.red, border:`1px solid ${C.red}`, fontFamily:'Orbitron,monospace', fontSize:10 }}>CONFIRM</button>
                      <button className="btn" onClick={()=>{setShowConfirm(false);setConfirmText('');}} style={{ padding:'5px 10px', color:C.dim, border:'1px solid #222' }}>CANCEL</button>
                    </div>
                  </div>
                )}

                <div className="card" style={{ borderColor:'rgba(0,207,255,0.1)', background:'rgba(0,207,255,0.02)', fontSize:11, color:'#3a6a4a', lineHeight:1.9 }}>
                  <div style={{ fontSize:9, color:C.blue, letterSpacing:2, marginBottom:5 }}>◈ EDUCATION</div>
                  <b style={{ color:C.green }}>A+</b> = 4/4 gates · perfect confluence · full size<br/>
                  <b style={{ color:C.blue }}>A</b> = 3/4 gates · good quality · normal size<br/>
                  <b style={{ color:'#444' }}>B/C</b> = blocked · never trade · wait for better<br/>
                  <b style={{ color:C.orange }}>Funding {'>'} +0.02%</b> = longs crowded → fade pumps<br/>
                  <b style={{ color:C.dim }}>Entry</b> = FVG 50% · <b style={{ color:C.dim }}>SL</b> = beyond sweep extreme
                </div>
              </>
            )}
          </div>
        )}

        {/* ═══ AGENTS ═══ */}
        {tab === 'AGENTS' && (
          <div className="slide" style={{ display:'flex', gap:9, flexWrap:'wrap' }}>
            <div className="card" style={{ flex:'1 1 260px' }}>
              <div style={{ fontSize:9, color:C.dim, letterSpacing:2, marginBottom:12 }}>◈ 5-AGENT COUNCIL (click agent to expand)</div>
              {council ? (
                <>
                  {council.council.agents.map(a => (
                    <AgentBar key={a.agent} name={a.agent} score={a.score} details={a.details} reasoning={a.reasoning} />
                  ))}
                  <div style={{ marginTop:14, padding:'8px 10px', background:'rgba(0,0,0,0.4)', borderRadius:3, borderLeft:`2px solid ${gradeColor(council.council.grade)}44` }}>
                    <div style={{ display:'flex', justifyContent:'space-between', marginBottom:4 }}>
                      <span style={{ fontSize:9, color:C.dim }}>WEIGHTED CONSENSUS</span>
                      <span style={{ fontFamily:'Orbitron,monospace', fontSize:14, fontWeight:700, color:scoreColor(council.council.consensusScore) }}>{council.council.consensusScore}/100</span>
                    </div>
                    <GradeBadge grade={council.council.grade} />
                    <div style={{ marginTop:6, fontSize:9, color:C.dim }}>Weights: STR 25% · LIQ 25% · ARR 20% · RISK 15% · EXEC 15%</div>
                    <div style={{ marginTop:4, fontSize:9 }}><span style={{ color:C.green }}>A+ ≥90</span> · <span style={{ color:C.blue }}>A ≥80</span> · <span style={{ color:'#555' }}>B/C blocked</span></div>
                  </div>
                </>
              ) : <div className="pulse" style={{ color:'#1a4a1a' }}>Running agents...</div>}
            </div>
            <div className="card" style={{ flex:'1 1 200px' }}>
              <div style={{ fontSize:9, color:C.dim, letterSpacing:2, marginBottom:10 }}>◈ AGENT LOGIC</div>
              {([
                ['STRUCTURE', 'BOS/CHoCH direction, MSS confirmation, momentum'],
                ['LIQUIDITY', 'HTF sweep quality, magnet proximity, confluence'],
                ['ARRAY',     'OB/FVG proximity, PD positioning, breaker blocks'],
                ['RISK',      'Killzone gate, balance ≥$30, RR ≥2:1, news filter'],
                ['EXECUTION', 'FVG 50% entry, SL beyond sweep, TP at liquidity'],
              ] as [AgentName, string][]).map(([n,d]) => (
                <div key={n} style={{ marginBottom:9, paddingBottom:9, borderBottom:`1px solid ${C.border}22` }}>
                  <div style={{ fontSize:10, color:AGENT_COLORS[n], marginBottom:2 }}>{AGENT_ICONS[n]} {n}</div>
                  <div style={{ fontSize:9, color:'#2a5a2a', lineHeight:1.5 }}>{d}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ═══ JOURNAL ═══ */}
        {tab === 'JOURNAL' && (
          <div className="slide">
            <div className="card">
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:10 }}>
                <span style={{ fontFamily:'Orbitron,monospace', fontSize:12, color:C.green }}>TRADE JOURNAL</span>
                <span style={{ fontSize:10, color:C.dim }}>{trades.length} trades</span>
              </div>
              {trades.length === 0
                ? <div style={{ textAlign:'center', padding:'30px', color:'#1a4a1a', fontSize:11 }}>No trades logged yet — go to SIGNAL tab</div>
                : <div style={{ overflowX:'auto' }}>
                    <table>
                      <thead><tr>{['TIME','PAIR','TF','DIR','ENTRY','SL','TP1','TP2','RR','GRADE','SCORE','KZ','MODE'].map(h=><th key={h}>{h}</th>)}</tr></thead>
                      <tbody>
                        {trades.map(t=>(
                          <tr key={t.id}>
                            <td style={{ color:C.dim }}>{new Date(t.executedAt).toLocaleTimeString('en-US',{hour12:false})}</td>
                            <td style={{ color:C.blue }}>{t.pair}</td>
                            <td style={{ color:C.dim }}>{t.timeframe}</td>
                            <td style={{ color:t.direction==='LONG'?C.green:C.red, fontWeight:700 }}>{t.direction}</td>
                            <td>{fp(t.entry)}</td>
                            <td style={{ color:C.red }}>{fp(t.stopLoss)}</td>
                            <td style={{ color:C.green }}>{fp(t.tp1)}</td>
                            <td style={{ color:C.green }}>{fp(t.tp2)}</td>
                            <td style={{ color:C.orange }}>{t.rr}:1</td>
                            <td><span style={{ color:gradeColor(t.grade) }}>{t.grade}</span></td>
                            <td style={{ color:scoreColor(t.council.consensusScore) }}>{t.council.consensusScore}</td>
                            <td style={{ color:C.orange, fontSize:9 }}>{t.killzone}</td>
                            <td><span style={{ color:t.mode==='REAL'?C.red:C.blue }}>{t.mode}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
              }
            </div>
          </div>
        )}

        {/* ═══ TERMINAL ═══ */}
        {tab === 'TERMINAL' && (
          <div className="slide" style={{ display:'flex', flexDirection:'column', gap:9 }}>
            <div className="card">
              <div style={{ display:'flex', justifyContent:'space-between', marginBottom:7 }}>
                <span style={{ fontSize:9, color:C.dim, letterSpacing:2 }}>◈ SYSTEM LOG</span>
                <button className="btn" onClick={()=>setLogs([])} style={{ padding:'2px 8px', fontSize:9, border:`1px solid ${C.border}` }}>CLEAR</button>
              </div>
              <div style={{ height:320, overflowY:'auto', padding:8, background:'rgba(0,0,0,0.6)', borderRadius:3, fontFamily:'JetBrains Mono,monospace', fontSize:10 }}>
                {logs.map((l,i)=>(
                  <div key={i} style={{ marginBottom:3, color:l.includes('[WS]')?C.blue:l.includes('REAL')?C.red:l.includes('✅')||l.includes('A+')?C.green:'#2a5a2a' }}>{l}</div>
                ))}
              </div>
            </div>
            <div className="card">
              <div style={{ fontSize:9, color:C.dim, letterSpacing:2, marginBottom:10 }}>◈ SYSTEM INFO</div>
              {[
                ['App Version', 'QuentrexClaw v5.1', C.green],
                ['Data Source', 'Binance Futures (WebSocket + REST)', C.blue],
                ['ICT Engine', 'Swings · BOS/CHoCH · OB · FVG · PD · Sweeps', C.dim],
                ['Agent Model', 'Rule-based (5 agents, weighted consensus)', C.orange],
                ['Execution', 'SIMULATE default · REAL requires exact phrase', C.dim],
                ['Timezone', 'MMT UTC+6:30 · Killzones: AKZ/LKZ/NYKZ', C.dim],
                ['Backend', 'None — 100% browser · localStorage journal', C.green],
              ].map(([l,v,c])=>(
                <div key={l as string} style={{ display:'flex', justifyContent:'space-between', padding:'4px 0', borderBottom:`1px solid ${C.border}22` }}>
                  <span style={{ fontSize:10, color:C.dim }}>{l}</span>
                  <span style={{ fontSize:10, color:c as string, fontFamily:'JetBrains Mono,monospace' }}>{v}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      <footer style={{ padding:'7px 16px', borderTop:`1px solid ${C.border}11`, display:'flex', justifyContent:'space-between', flexWrap:'wrap', gap:4, color:'#1a3a1a', fontSize:8, fontFamily:'JetBrains Mono,monospace' }}>
        <span>QuentrexClaw v5.1 · Zero-cost ICT/SMC · Binance Futures · Browser-only</span>
        <div style={{ display:'flex', gap:10 }}>
          <span>15 Pairs · 5 Agents · MMT Killzones</span>
          <span style={{ color:connected?C.green:'#333' }}>● {connected?'LIVE':'...'}</span>
        </div>
      </footer>
    </div>
  );
}
