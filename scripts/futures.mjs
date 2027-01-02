// 台指期：期交所每天約 16:50 公布的每筆成交檔，算日盤、夜盤的 1 分K 和作手。規則跟元股 App 一樣：
// 只看大台（TX）單一月份的成交，比同月份上一筆高算買、比上一筆低算賣、一樣就沿用這一盤的方向，每一盤重新開始
import fs from 'fs'; import zlib from 'zlib'; import { serial, ymd, taipei, has, at, readJson, savedDays } from './lib.mjs'; import '../site/engine.js'; import { problem, seal, unseal } from './lock.mjs';
const FILE = 'data/tx.bin', URLS = process.env.TAIFEX || 'https://www.taifex.com.tw/file/taifex/Dailydownload/DailydownloadCSV/', KEEP = 20, nap = ms => new Promise(r => setTimeout(r, ms)), log = (...a) => console.log('台指期', ...a);
export const code = k => String(Math.floor(k / 12)) + String(k % 12 + 1).padStart(2, '0');
export const loadTx = () => has(FILE) ? JSON.parse(unseal(fs.readFileSync(at(FILE)))) : { days: [], min: [] };

export function unzip(b) { const i = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])), cd = b.readUInt32LE(i + 16), size = b.readUInt32LE(cd + 20), lo = b.readUInt32LE(cd + 42), s = lo + 30 + b.readUInt16LE(lo + 26) + b.readUInt16LE(lo + 28), raw = b.subarray(s, s + size); return b.readUInt16LE(cd + 10) === 8 ? zlib.inflateRawSync(raw) : raw; }
// 回傳 {月份: {n: 夜盤, d: 日盤}}，每一筆是 [分鐘, 價格, 口數]，nd 是夜盤開始那天
export function parse(text, d, want) {
  const out = Object.fromEntries(want.map(m => [m, { n: [], d: [] }])), key = d.replaceAll('-', ''); let nd = null, i = 0;
  while (i < text.length) { let j = text.indexOf('\n', i); if (j < 0) j = text.length; if (text.startsWith(',TX ', i + 8)) { const p = text.slice(i, j).split(','), m = out[p[2].trim()]; if (m) { const t = p[3].trim().padStart(6, '0'), day = p[0] === key && t >= '084500' && t <= '134500', mm = +t.slice(0, 2) * 60 + +t.slice(2, 4); if (!day) nd ??= p[0]; m[day ? 'd' : 'n'].push([day ? Math.min(mm - 525, 299) : Math.min((mm - 900 + 1440) % 1440, 839), +p[4], +p[5] / 2]); } } i = j + 1; }
  return { out, nd: nd && `${nd.slice(0, 4)}-${nd.slice(4, 6)}-${nd.slice(6)}` };
}
// 一盤：1 分K [開, 高, 低, 收, 作手] 和整盤的 [開, 高, 低, 收, 作手, 口數]，prev 是同月份上一筆成交價
export function session(rows, prev, len) {
  const min = Array(len).fill(null); let e = 0, last = prev, z = 0, v = 0, h = -Infinity, l = Infinity;
  for (const [i, p, s] of rows) { if (last != null) { if (p > last) e = 1; else if (p < last) e = -1; } last = p; const q = e * s, b = min[i] ??= [p, p, p, p, 0]; if (p > b[1]) b[1] = p; if (p < b[2]) b[2] = p; b[3] = p; b[4] += q; z += q; v += s; if (p > h) h = p; if (p < l) l = p; }
  return { min, sum: rows.length ? [rows[0][1], h, l, last, Math.round(z), Math.round(v)] : null, last };
}
// 1 分K 壓成一行字：開盤跟上一根收盤的差、上影、下影、實體、作手
const pack = min => { let pc = 0; return min.map(b => { if (!b) return ''; const [o, h, l, c, z] = b, s = [o - pc, h - Math.max(o, c), Math.min(o, c) - l, c - o, Math.round(z)].join(','); pc = c; return s; }).join(';'); };

export async function get(d) {
  if (process.env.TAIFEX_DIR) { const f = fs.readdirSync(process.env.TAIFEX_DIR).find(f => f.endsWith(`Daily_${d.replaceAll('-', '_')}.zip`)); return f ? fs.readFileSync(process.env.TAIFEX_DIR + '/' + f) : null; }
  for (let i = 1; ; i++) try { const r = await fetch(`${URLS}Daily_${d.replaceAll('-', '_')}.zip`, { signal: AbortSignal.timeout(90000) }); if (r.status === 404) return null; if (r.status === 403) throw Object.assign(new Error('期交所拒絕下載，HTTP 403'), { deny: 1 }); if (!r.ok) throw new Error('HTTP ' + r.status); const b = Buffer.from(await r.arrayBuffer()); return b.length > 1000 && b[0] === 0x50 && b[1] === 0x4b ? b : null; } catch (e) { if (i >= 3 || e.deny) throw e; await nap(5000 * i); }
}
// 早上 5 點多的檔只有昨晚的夜盤，下午 16:50 左右才補上日盤。只有夜盤的先存起來，之後再抓一次換掉
// 星期五和放假前的夜盤，歸在下一個交易日的檔，所以今天沒有檔時要往後找
const PREV = { '2026-11-16': { 202611: { last: 43834 }, 202612: { last: 43917 } } }; // 第一個檔之前的收盤價
export async function futures() {
  let X; try { X = loadTx(); } catch (e) { log('舊的存檔打不開，重新抓'); X = { days: [], min: [] }; }
  const T = taipei(), today = serial(T.day), half = X.days.at(-1)?.half ? X.days.pop() : null, first = X.days.at(-1)?.d, trading = new Set([...readJson('data/seed.json').days.map(ymd), ...savedDays()]); let got = 0, bad = '', wait = null, no = 0; if (half) X.min = X.min.filter(x => x.d !== half.d);
  for (let s = first ? serial(first) + 1 : today - 45; s <= today + 12; s++) {
    if (new Date(s * 864e5).getUTCDay() % 6 === 0) continue; if (s > today && X.days.at(-1)?.d >= T.day) break; const d = ymd(s);
    // 被拒絕（403）就不重試。沒開盤的日子被拒絕，不能卡住後面的日子，往下一天看
    let b; try { b = await get(d); } catch (e) { if (!bad || trading.has(d)) bad = `${d} 下載失敗（${e.message}）`; if (e.deny && !trading.has(d) && (s < today || !no++)) { await nap(process.env.TAIFEX ? 5 : 2000); continue; } break; } if (!process.env.TAIFEX_DIR) await nap(process.env.TAIFEX ? 5 : 2000);
    // 確定有開盤的日子卻沒有檔，先停在這裡，下次再試，不然後面的環境會少算一天
    if (!b) { if (trading.has(d) && X.days.length && today - s < 10) { bad = d + ' 的檔案還沒有'; break; } continue; }
    const cal = TRAP.calendar([...X.days.map(x => serial(x.d)), s]), k = cal(s), want = [code(k), code(k + 1)], P = parse(unzip(b).toString('latin1'), d, want), prev = X.days.at(-1)?.c || PREV[d] || {}, rec = { d, nd: P.nd, c: {} }, min = [];
    for (const m of want) { const n = session(P.out[m].n, prev[m]?.last ?? null, 840), a = session(P.out[m].d, n.last, 300); rec.c[m] = { n: n.sum, d: a.sum, last: a.last }; if (m === want[0]) { if (n.sum) min.push({ d, s: 'n', nd: P.nd, m, b: pack(n.min) }); if (a.sum) min.push({ d, s: 'd', nd: d, m, b: pack(a.min) }); } }
    const c = rec.c[want[0]]; if (!c.d && !c.n) { log(d, '檔案裡沒有大台的成交'); continue; } if (!c.d) rec.half = 1; if (rec.half && s < today) { wait = [rec, min]; continue; } X.days.push(rec); X.min.push(...min); got++; bad = ''; log(d, want[0], !c.d ? '只有夜盤' : c.n ? '夜盤、日盤都有' : '只有日盤'); if (rec.half) break;
  }
  // 過去的日子只有夜盤（例如颱風假）：那個夜盤會歸到下一個交易日的檔，等不到才留著
  if (wait && !(X.days.at(-1)?.d > wait[0].d)) { X.days.push(wait[0]); X.min.push(...wait[1]); got++; }
  if (half && X.days.at(-1)?.d !== half.d && bad) return bad; // 這次沒抓到，舊的夜盤留著
  // 最近十天的分K 有缺的，再抓一次那天的檔補回來
  const cal = TRAP.calendar(X.days.map(x => serial(x.d))), lost = x => { const c = x.c[code(cal(serial(x.d)))], no = s => !X.min.some(y => y.d === x.d && y.s === s); return !x.half && c && (c.n && no('n') || c.d && no('d')); };
  for (const x of X.days.slice(-KEEP / 2).filter(lost)) { let b; try { b = await get(x.d); } catch (e) { bad ||= `${x.d} 的分K 沒補到（${e.message}）`; break; } if (!process.env.TAIFEX_DIR) await nap(2000); if (!b) continue; const m = code(cal(serial(x.d))), P = parse(unzip(b).toString('latin1'), x.d, [m]), n = session(P.out[m].n, X.days[X.days.indexOf(x) - 1]?.c[m]?.last ?? null, 840), a = session(P.out[m].d, n.last, 300); X.min = X.min.filter(y => y.d !== x.d); if (n.sum) X.min.push({ d: x.d, s: 'n', nd: P.nd, m, b: pack(n.min) }); if (a.sum) X.min.push({ d: x.d, s: 'd', nd: x.d, m, b: pack(a.min) }); got++; log(x.d, '補回分K'); }
  X.min.sort((p, q) => p.d < q.d ? -1 : p.d > q.d ? 1 : p.s < q.s ? 1 : -1); X.min = X.min.slice(-KEEP); if (got) fs.writeFileSync(at(FILE), seal(JSON.stringify(X))); log(`存了 ${X.days.length} 天，到 ${X.days.at(-1)?.d}${X.days.at(-1)?.half ? ' 的夜盤' : ''}，這次抓了 ${got} 天`); return bad;
}
// 給網頁的：每天的日盤、夜盤，每一期一開始的環境，和最近幾盤的 1 分K
// 一開始的環境：新合約在結算那一週（星期一到結算日）自己的作手加起來。那幾天有缺就不算，那一期不畫線
export function txPage(X, trading) {
  const D = X.days, ds = D.map(x => serial(x.d)), cal = TRAP.calendar(ds), init = { day: {}, full: {} }, sum = (L, f) => L.reduce((a, x) => a + f(x), 0), whole = (a, b) => trading.filter(t => t >= a && t <= b).every(t => ds.includes(t));
  for (const k of new Set(ds.map(cal))) { const set = D.filter(x => cal(serial(x.d)) === k - 1).at(-1); if (!set) continue; const s = serial(set.d), mon = s - ((new Date(s * 864e5).getUTCDay() || 7) - 1), W = D.filter(x => serial(x.d) >= mon && serial(x.d) <= s), m = code(k); if (!whole(mon, s) || W.some(x => !x.c[m]?.d)) continue; init.day[k] = sum(W, x => x.c[m].d[4]); init.full[k] = sum(W, x => x.c[m].d[4] + (x.c[m].n?.[4] || 0)); }
  return { days: D.map(x => { const m = code(cal(serial(x.d))), c = x.c[m]; return [serial(x.d), m, c?.n?.slice(0, 5) || null, c?.d?.slice(0, 5) || null]; }), init, min: X.min.map(x => [x.s, serial(x.nd), x.m, x.b, serial(x.d)]).reverse(), gaps: trading.filter(t => t > ds[0] && t < ds.at(-1) && !ds.includes(t)) };
}
// 日K 最後一天（日盤收完的）有沒有剛出現套牢，給手機通知用
export function txNews(T) {
  const cal = TRAP.calendar(T.days.map(x => x[0])), D = T.days.filter(x => x[3]), d = D.at(-1)?.[0], x = []; if (d == null) return null;
  for (const [k, name] of [['full', '日盤加夜盤'], ['day', '只看日盤']]) { const B = D.map(([d, , n, a]) => { const L = k === 'day' ? [a] : [n, a].filter(Boolean); return { d, h: Math.max(...L.map(v => v[1])), l: Math.min(...L.map(v => v[2])), c: a[3], z: T.init[k][cal(d)] == null ? null : L.reduce((s, v) => s + v[4], 0) }; }), g = TRAP.run(B, cal, T.init[k]).last; if (g && B[g.i].d === d) x.push([name, g.side, g.line, g.price]); }
  return { d: ymd(d), x };
}
if (process.argv[1]?.endsWith('futures.mjs')) { if (problem) { console.error('::error::' + problem); process.exit(1); } try { const bad = await futures(); if (bad) console.log('::warning::台指期：' + bad); } catch (e) { console.log('::warning::台指期這次沒更新：' + e.message); } }
