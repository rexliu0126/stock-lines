// 補上一期的作手：種子日K 最後那一期，每一檔用 1 分K 估。只要跑一次，中斷了再跑會接著抓
import { serial, ymd, readJson, savedDays, minuteFlow, loadPast, savePast } from './lib.mjs'; import '../site/engine.js'; import { problem, unlock } from './lock.mjs';
const E = process.env, KEY = (E.FUGLE_KEY || '').trim(), API = E.FUGLE_API || 'https://api.fugle.tw/marketdata/v1.0/stock', GAP = +(E.GAP_MS || 1020), END = Date.now() + +(E.PAST_MIN || 170) * 6e4, nap = ms => new Promise(r => setTimeout(r, ms)), log = (...a) => console.log('上一期', ...a);
if (problem || !KEY) { console.log('::warning::上一期沒有補：' + (problem || '還沒設定 FUGLE_KEY')); process.exit(0); } unlock();
const seed = readJson('data/seed.json'), days = [...new Set([...seed.days, ...savedDays().map(serial)])].sort((a, b) => a - b), cal = TRAP.calendar(days), k = cal(seed.days.at(-1)), D = seed.days.filter(d => cal(d) === k), P = loadPast(); P.d = D.map(ymd);
// 每一檔、每一天的前一天收盤
const closes = text => { let p = 0, i = 0; const out = {}; for (const s of text.split(';')) { if (s[0] === '#') { i += +s.slice(1); continue; } if (s !== '-') { p += +s.slice(0, s.indexOf(',')); out[seed.days[i]] = p; } i++; } return out; };
const todo = seed.s.filter(r => !P.t[r[0]]).sort((a, b) => b[4] - a[4]); log(P.d[0], '到', P.d.at(-1), D.length, '天，要補', todo.length, '檔'); let next = 0, n = 0, miss = 0, stop = '';
async function get(path) { for (let i = 1; ; i++) { const w = next - Date.now(); if (w > 0) await nap(w); next = Date.now() + GAP; let r; try { r = await fetch(API + path, { headers: { 'X-API-KEY': KEY, accept: 'application/json' }, signal: AbortSignal.timeout(60000) }); if (r.ok) return await r.json(); } catch (e) { if (i >= 5) throw e; await nap(3000 * i); continue; } if (r.status === 404) return null; if (r.status === 401 || r.status === 403) throw new Error('富果不給抓（' + r.status + '）'); if (i >= 8) throw new Error('HTTP ' + r.status); await nap(E.GAP_MS ? 5 : r.status === 429 ? 1000 * Math.min(60, +(r.headers.get('retry-after') || 0) || 5 * i) : 3000 * i); } }
for (const [c, , , , , un, text] of todo) {
  if (Date.now() > END) { stop = '時間到了，剩下的下次再補'; break; } let j; try { j = await get(`/historical/candles/${c}?timeframe=1&sort=asc&from=${P.d[0]}&to=${P.d.at(-1)}`); } catch (e) { if (/不給抓/.test(e.message)) { stop = e.message; break; } miss++; continue; }
  const by = {}, C = closes(text); for (const b of j?.data || []) (by[String(b.date).slice(0, 10)] ??= []).push(b); let pc = Object.entries(C).filter(([d]) => +d < D[0]).at(-1)?.[1] ?? null; if (pc != null) pc = pc * un / 100;
  P.t[c] = D.map(d => { const B = (by[ymd(d)] || []).sort((a, b) => a.date < b.date ? -1 : 1), z = B.length ? minuteFlow(B, pc).a : null; if (C[d] != null) pc = C[d] * un / 100; return z; }); if (!j) miss++; if (++n % 200 === 0) { savePast(P); log('已補', n, '檔'); }
}
if (n) savePast(P); log('補完', n, '檔，沒有資料', miss, stop && '｜' + stop);
