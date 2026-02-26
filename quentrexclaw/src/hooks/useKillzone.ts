import { useState, useEffect } from 'react';
import type { Killzone } from '../types';

export const KILLZONE_DEFS = [
  { name: 'AKZ' as const,  label: 'Asian Killzone',    startH: 6,  startM: 30, endH: 10, endM: 0,  color: '#00ff41' },
  { name: 'LKZ' as const,  label: 'London Killzone',   startH: 13, startM: 0,  endH: 17, endM: 0,  color: '#00cfff' },
  { name: 'NYKZ' as const, label: 'New York Killzone', startH: 18, startM: 15, endH: 22, endM: 15, color: '#ff9500' },
];

export function getMMTTime(date = new Date()): Date {
  const utcMs = date.getTime() + date.getTimezoneOffset() * 60000;
  return new Date(utcMs + 6.5 * 3600000);
}

export function getActiveKillzone(mmtTime: Date): Killzone | null {
  const h = mmtTime.getHours(), m = mmtTime.getMinutes();
  const totalMins = h * 60 + m;
  const FLATTEN = 22 * 60 + 5;
  for (const kz of KILLZONE_DEFS) {
    const start = kz.startH * 60 + kz.startM;
    const end   = Math.min(kz.endH * 60 + kz.endM, FLATTEN);
    if (totalMins >= start && totalMins < end) {
      return { ...kz, active: true, minutesRemaining: end - totalMins };
    }
  }
  return null;
}

export function useKillzone() {
  const [mmtTime, setMmtTime] = useState(getMMTTime());
  const [killzone, setKillzone] = useState<Killzone | null>(getActiveKillzone(getMMTTime()));

  useEffect(() => {
    const t = setInterval(() => {
      const mmt = getMMTTime();
      setMmtTime(mmt);
      setKillzone(getActiveKillzone(mmt));
    }, 1000);
    return () => clearInterval(t);
  }, []);

  const mmtStr  = mmtTime.toLocaleTimeString('en-US', { hour12: false });
  const mmtDate = mmtTime.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

  const totalMins = mmtTime.getHours() * 60 + mmtTime.getMinutes();
  const nextKZ = (() => {
    for (const kz of KILLZONE_DEFS) {
      const start = kz.startH * 60 + kz.startM;
      if (start > totalMins) return { ...kz, minsUntil: start - totalMins };
    }
    return { ...KILLZONE_DEFS[0], minsUntil: (24 * 60 - totalMins) + KILLZONE_DEFS[0].startH * 60 + KILLZONE_DEFS[0].startM };
  })();

  return { killzone, mmtTime, mmtStr, mmtDate, nextKZ };
}
