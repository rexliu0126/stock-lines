// 共用的小工具和作手的算法
import fs from 'fs'; import { seal, unseal } from './lock.mjs';
export const DAY = 864e5, serial = s => Date.parse(s + 'T00:00:00Z') / DAY, ymd = d => new Date(d * DAY).toISOString().slice(0, 10);
// 測試用：FAKE_NOW 是假的現在，FAKE_SPEED 是每一秒當成幾秒
const T0 = Date.now(); export const now = () => process.env.FAKE_NOW ? Date.parse(process.env.FAKE_NOW) + (Date.now() - T0) * +(process.env.FAKE_SPEED || 0) : Date.now();
export const taipei = () => { const t = new Date(now() + 8 * 36e5); return { day: t.toISOString().slice(0, 10), hm: t.getUTCHours() * 100 + t.getUTCMinutes(), text: t.toISOString().slice(0, 16).replace('T', ' ') }; };
export const ROOT = new URL('..', import.meta.url), at = p => new URL(p, ROOT), readJson = p => JSON.parse(fs.readFileSync(at(p), 'utf8'));
export const has = p => fs.existsSync(at(p));

// 作手：成交價比上一筆高算買、比上一筆低算賣、一樣就沿用上一筆的方向，買的張數減賣的張數
// 開盤第一筆要跟前一天收盤比。那個價格遇到除權息要換成參考價，所以開盤同價的那一段先分開記：
// a 之後的作手、b 開盤那一段的張數、p0 開盤價、e 收盤時的方向
export function tickFlow(trades) {
  let a = 0, b = 0, p0 = null, last = null, e = 0, h = -Infinity, l = Infinity, v = 0;
  for (const [p, s] of trades) { if (last === null) p0 = p; else if (p > last) e = 1; else if (p < last) e = -1; if (e) a += e * s; else b += s; last = p; if (p > h) h = p; if (p < l) l = p; v += s; }
  return { a, b, p0, e, o: p0, h, l, c: last, v };
}
// 沒有逐筆的日子用 1 分K 估
export function minuteFlow(bars, pc) {
  let z = 0, e = 0;
  for (const { open: o, high: h, low: l, close: c, volume: v } of bars) { pc ??= o; if (c > pc) e = 1; else if (c < pc) e = -1; const r = Math.max(h, pc) - Math.min(l, pc); z += r ? v * (c - pc) / r : v * e; pc = c; }
  return { a: Math.round(z * 10) / 10, e };
}
// 一天的作手：t = [a, b, p0, e, 來源]，ref 是前一天收盤（除權息那天用參考價），pe 是前一天收盤時的方向
export const force = ([a, b, p0], ref, pe = 0) => b ? a + b * (ref == null ? 0 : p0 > ref ? 1 : p0 < ref ? -1 : pe) : a;

// 個股分K：一天切成 54 根 5 分K（09:00～13:30），每一根是 [開, 高, 低, 收, 作手, 開盤還分不出方向的張數]，價格的單位是分。
// 收盤那一筆在 13:30，算進最後一根。成交時間是微秒。60、30、15 分都由 5 分併起來
export const BARS = 54;
export function fiveMin(trades) {
  const B = Array(BARS).fill(null); let e = 0, last = null;
  for (const [p, s, , t] of trades) { if (last !== null) { if (p > last) e = 1; else if (p < last) e = -1; } last = p; const sec = t > 1e14 ? t / 1e6 : t > 1e11 ? t / 1e3 : t, i = Math.min(BARS - 1, Math.max(0, Math.floor(((sec + 288e2) % 864e2 - 324e2) / 300))), q = Math.round(p * 100), b = B[i] ??= [q, q, q, q, 0, 0]; if (q > b[1]) b[1] = q; if (q < b[2]) b[2] = q; b[3] = q; if (e) b[4] += e * s; else b[5] += s; }
  return B;
}
// 壓成一行字：單位|開盤跟上一根收盤的差, 上影, 下影, 實體, 作手（分不出方向的張數有才寫）
const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; }, r1 = v => Math.round(v * 10) / 10;
export const packMin = B => { let u = 0, pc = 0; for (const b of B) if (b) for (const v of b.slice(0, 4)) u = gcd(u, v); u ||= 1; return u + '|' + B.map(b => { if (!b) return ''; const [o, h, l, c, z, n] = b, s = [(o - pc) / u, (h - Math.max(o, c)) / u, (Math.min(o, c) - l) / u, (c - o) / u, r1(z)]; if (n) s.push(r1(n)); pc = c; return s.join(','); }).join(';').replace(/;+$/, ''); };
export const openMin = text => { const [u, body] = text.split('|'); let pc = 0; return body.split(';').map(t => { if (!t) return null; const [a, up, dn, k, z, n = 0] = t.split(',').map(Number), o = pc + a, c = o + k, h = Math.max(o, c) + up, l = Math.min(o, c) - dn; pc = c; return [o * u, h * u, l * u, c * u, z, n]; }); };
// 每天一個檔，是富果算出來的，所以加密。只留最近十天
const minFile = d => `data/min/${d}.bin`, KEEP_MIN = 10;
export const minDays = () => has('data/min') ? fs.readdirSync(at('data/min')).filter(f => /^\d{4}-\d\d-\d\d\.bin$/.test(f)).map(f => f.slice(0, 10)).sort() : [], loadMin = d => has(minFile(d)) ? JSON.parse(unseal(fs.readFileSync(at(minFile(d))))) : {};
export function saveMin(d, M) { if (!Object.keys(M).length) return; fs.mkdirSync(at('data/min'), { recursive: true }); fs.writeFileSync(at(minFile(d)), seal('{\n' + Object.keys(M).sort().map(c => JSON.stringify(c) + ':' + JSON.stringify(M[c])).join(',\n') + '\n}')); for (const x of minDays().slice(0, -KEEP_MIN)) fs.rmSync(at(minFile(x))); }

// 一天兩個檔。.json 是官方日K，公開：px [開, 高, 低, 收, 張數]、ex 除權息、nm 新上市的名稱
// .bin 是富果算出來的，加密：t 作手、ref 除權息的參考價、px 官方日K 還沒出來時先用成交算的（fx 記是哪幾檔）
const plain = d => `data/day/${d}.json`, bin = d => `data/day/${d}.bin`, lines = o => '{\n' + Object.keys(o).sort().map(k => JSON.stringify(k) + ':' + JSON.stringify(o[k])).join(',\n') + '\n}';
export function loadDay(d) { const P = has(plain(d)) ? readJson(plain(d)) : { d, px: {} }, B = has(bin(d)) ? JSON.parse(unseal(fs.readFileSync(at(bin(d))))) : { t: {} }; return { ...P, ...B, px: { ...B.px, ...P.px }, fx: Object.fromEntries(Object.keys(B.px || {}).filter(c => !P.px[c]).map(c => [c, 1])) }; }
export function saveDay(D) {
  const open = {}, own = {}; for (const c in D.px) (D.fx?.[c] ? own : open)[c] = D.px[c];
  if (Object.keys(open).length) fs.writeFileSync(at(plain(D.d)), `{"d":${JSON.stringify(D.d)},\n"src":${JSON.stringify(D.src || '')}` + (D.ex ? `,\n"ex":${JSON.stringify(D.ex)}` : '') + (D.nm ? `,\n"nm":${JSON.stringify(D.nm)}` : '') + `,\n"px":${lines(open)}}\n`);
  if (Object.keys(D.t || {}).length || D.ref || Object.keys(own).length) fs.writeFileSync(at(bin(D.d)), seal(JSON.stringify({ t: D.t || {}, ...(D.ref && { ref: D.ref }), px: own })));
}
export const savedDays = () => [...new Set(fs.readdirSync(at('data/day')).filter(f => /^\d{4}-\d\d-\d\d\.(json|bin)$/.test(f)).map(f => f.slice(0, 10)))].sort();
// 上一期的作手，用 1 分K 估的。past.mjs 補抓一次，之後不再變：d 是日期，t 是每一檔每一天的作手
const PAST = 'data/past.bin'; export const loadPast = () => has(PAST) ? JSON.parse(unseal(fs.readFileSync(at(PAST)))) : { d: [], t: {} }, savePast = P => fs.writeFileSync(at(PAST), seal(JSON.stringify(P)));
