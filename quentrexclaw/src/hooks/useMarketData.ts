import { useState, useEffect, useRef, useCallback } from 'react';
import type { Candle, Ticker, OrderBook, Timeframe } from '../types';

const BINANCE_REST = 'https://fapi.binance.com';
const BINANCE_WS   = 'wss://fstream.binance.com/stream';

async function bFetch<T>(path: string, params: Record<string,string> = {}): Promise<T> {
  const url = new URL(`${BINANCE_REST}${path}`);
  Object.entries(params).forEach(([k,v]) => url.searchParams.set(k,v));
  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Binance ${path}: ${res.status}`);
  return res.json() as Promise<T>;
}

export async function fetchCandles(symbol: string, interval: Timeframe, limit = 500): Promise<Candle[]> {
  const raw = await bFetch<[number,string,string,string,string,string][]>('/fapi/v1/klines', { symbol: symbol.toUpperCase(), interval, limit: String(limit) });
  return raw.map(k => ({ time: k[0], open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] }));
}

export async function fetchOrderBook(symbol: string): Promise<OrderBook> {
  const raw = await bFetch<{ bids: [string,string][]; asks: [string,string][]; T: number }>('/fapi/v1/depth', { symbol: symbol.toUpperCase(), limit: '10' });
  return { bids: raw.bids.map(([p,q]) => ({ price: +p, qty: +q })), asks: raw.asks.map(([p,q]) => ({ price: +p, qty: +q })), timestamp: raw.T };
}

async function fetchTickerInfo(symbol: string): Promise<Partial<Ticker>> {
  const sym = symbol.toUpperCase();
  const [t24, fund] = await Promise.allSettled([
    bFetch<{ lastPrice:string; priceChangePercent:string; highPrice:string; lowPrice:string; quoteVolume:string }>('/fapi/v1/ticker/24hr', { symbol: sym }),
    bFetch<{ lastFundingRate:string; markPrice:string }>('/fapi/v1/premiumIndex', { symbol: sym }),
  ]);
  return {
    symbol: sym,
    price:    t24.status==='fulfilled' ? +t24.value.lastPrice : undefined,
    change24h:t24.status==='fulfilled' ? +t24.value.priceChangePercent : undefined,
    vol24h:   t24.status==='fulfilled' ? +t24.value.quoteVolume/1e6 : undefined,
    high24h:  t24.status==='fulfilled' ? +t24.value.highPrice : undefined,
    low24h:   t24.status==='fulfilled' ? +t24.value.lowPrice : undefined,
    fundingRate: fund.status==='fulfilled' ? +fund.value.lastFundingRate*100 : undefined,
    markPrice:   fund.status==='fulfilled' ? +fund.value.markPrice : undefined,
  } as Partial<Ticker>;
}

export interface UseMarketDataReturn {
  candles: Candle[]; ticker: Partial<Ticker> | null; orderBook: OrderBook | null;
  connected: boolean; loading: boolean; error: string | null; refresh: () => void;
}

export function useMarketData(symbol: string, timeframe: Timeframe): UseMarketDataReturn {
  const [candles, setCandles]     = useState<Candle[]>([]);
  const [ticker, setTicker]       = useState<Partial<Ticker> | null>(null);
  const [orderBook, setOrderBook] = useState<OrderBook | null>(null);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState<string | null>(null);

  const wsRef      = useRef<WebSocket | null>(null);
  const reconnRef  = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRef  = useRef(true);
  const symRef     = useRef(symbol);
  const tfRef      = useRef(timeframe);

  const loadRest = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [c, t] = await Promise.all([fetchCandles(symRef.current, tfRef.current, 500), fetchTickerInfo(symRef.current)]);
      if (activeRef.current) { setCandles(c); setTicker(t); }
      fetchOrderBook(symRef.current).then(ob => { if (activeRef.current) setOrderBook(ob); }).catch(() => {});
    } catch {
      setError('Binance REST failed — WebSocket still active');
    } finally {
      if (activeRef.current) setLoading(false);
    }
  }, []);

  const connectWS = useCallback(() => {
    if (!activeRef.current) return;
    const sym = symRef.current.toLowerCase();
    const tf  = tfRef.current;
    const streams = [`${sym}@kline_${tf}`, `${sym}@ticker`, `${sym}@depth5@100ms`].join('/');
    const ws = new WebSocket(`${BINANCE_WS}?streams=${streams}`);
    wsRef.current = ws;
    ws.onopen = () => { if (activeRef.current) setConnected(true); };
    ws.onmessage = (ev: MessageEvent) => {
      try {
        const msg = JSON.parse(ev.data as string);
        const stream  = (msg.stream as string) ?? '';
        const payload = msg.data ?? msg;
        if (stream.includes('@kline')) {
          const k = payload.k;
          const candle: Candle = { time: k.t as number, open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v };
          setCandles(prev => {
            if (!prev.length) return [candle];
            const last = prev[prev.length - 1];
            if (last.time === candle.time) return [...prev.slice(0, -1), candle];
            return k.x ? [...prev.slice(-499), candle] : [...prev.slice(0, -1), candle];
          });
        }
        if (stream.includes('@ticker')) {
          setTicker(prev => ({ ...prev, price: +payload.c, change24h: +payload.P, vol24h: +payload.q/1e6, high24h: +payload.h, low24h: +payload.l }));
        }
        if (stream.includes('@depth5')) {
          setOrderBook({
            bids: ((payload.b ?? []) as [string,string][]).map(([p,q]) => ({ price: +p, qty: +q })),
            asks: ((payload.a ?? []) as [string,string][]).map(([p,q]) => ({ price: +p, qty: +q })),
            timestamp: Date.now(),
          });
        }
      } catch { /* ignore parse errors */ }
    };
    ws.onerror = () => { if (activeRef.current) setError('WebSocket error'); };
    ws.onclose = () => {
      if (activeRef.current) {
        setConnected(false);
        reconnRef.current = setTimeout(connectWS, 3000);
      }
    };
  }, []);

  useEffect(() => {
    activeRef.current = true;
    symRef.current = symbol;
    tfRef.current  = timeframe;
    setCandles([]); setTicker(null); setConnected(false);
    loadRest().then(connectWS);
    const fundingInterval = setInterval(() => {
      if (activeRef.current) fetchTickerInfo(symRef.current).then(t => { if (activeRef.current) setTicker(prev => ({ ...prev, ...t })); }).catch(() => {});
    }, 60000);
    return () => {
      activeRef.current = false;
      clearInterval(fundingInterval);
      if (reconnRef.current) clearTimeout(reconnRef.current);
      if (wsRef.current) { wsRef.current.close(); wsRef.current = null; }
    };
  }, [symbol, timeframe, loadRest, connectWS]);

  return { candles, ticker, orderBook, connected, loading, error, refresh: loadRest };
}
