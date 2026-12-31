// 每個交易日收盤後跑：官方日K、富果每一筆成交、缺的日子用 1 分K 估
import { serial, ymd, taipei, now, readJson, loadDay, saveDay, savedDays, tickFlow, minuteFlow, fiveMin, packMin, loadMin, saveMin } from './lib.mjs'; import '../site/engine.js'; import { problem, unlock } from './lock.mjs';
const E = process.env, KEY = (E.FUGLE_KEY || '').trim(), API = E.FUGLE_API || 'https://api.fugle.tw/marketdata/v1.0/stock', TWSE = E.TWSE_API || 'https://www.twse.com.tw', TPEX = E.TPEX_API || 'https://www.tpex.org.tw', TOPEN = E.TWSE_OPEN || 'https://openapi.twse.com.tw';
const GAP = +(E.GAP_MS || 1020), END = Date.now() + +(E.MAX_MIN || 330) * 6e4, log = (...a) => console.log(new Date(now() + 8 * 36e5).toISOString().slice(11, 19), ...a), nap = ms => new Promise(r => setTimeout(r, ms)), left = () => END - Date.now();
if (problem) { console.error('::error::' + problem); process.exit(1); } const changed = unlock(); if (changed) console.log('::warning::' + changed);
const num = s => { const v = +String(s ?? '').replace(/[,\s]/g, ''); return Number.isFinite(v) ? v : NaN; }, r2 = v => Math.round(v * 1e4) / 1e4;

// ---------- 官方日K ----------
const UA = { 'user-agent': 'Mozilla/5.0 (stock-lines daily update)', accept: 'application/json' };
const down = {};
async function plain(url, tries = 3) { const host = new URL(url).host; if (down[host]) throw new Error('這次連不上，略過'); for (let i = 1; ; i++) { try { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(40000) }); if (!r.ok) throw new Error('HTTP ' + r.status); const s = await r.text(); try { return JSON.parse(s); } catch { throw new Error('不是 JSON：' + s.slice(0, 80).replace(/\s+/g, ' ')); } } catch (e) { if (i >= tries) { down[host] = 1; throw e; } await nap(E.GAP_MS ? 5 : 4000 * i); } } }
const table = (j, a, b) => (j.tables || []).find(t => t.fields?.includes(a) && t.fields.some(f => f.startsWith(b)) && t.data?.length), idx = (t, ...n) => n.map(k => t.fields.findIndex(f => f === k || f.startsWith(k)));
function add(D, code, name, m, q, ex) { const [o, h, l, c, v] = q; if (!(c > 0) || !(o > 0)) return; D.px[code] = [o, h, l, c, Math.round(v / 1000)]; if (D.fx) delete D.fx[code]; if (ex) (D.ex ??= {})[code] = 1; if (!KNOWN[code] && /^[1-9]\d{3}$/.test(code) && !/^91/.test(code)) (D.nm ??= {})[code] = [name, m]; }
async function official(d) {
  const D = loadDay(d), k = d.replaceAll('-', ''), before = Object.keys(D.px).length, got = [];
  try { const j = await plain(`${TWSE}/rwd/zh/afterTrading/MI_INDEX?date=${k}&type=ALLBUT0999&response=json`), t = table(j, '證券代號', '收盤價'); if (t && String(j.date) === k) { const [c, n, v, o, h, l, e, s] = idx(t, '證券代號', '證券名稱', '成交股數', '開盤價', '最高價', '最低價', '收盤價', '漲跌(+/-)'); for (const r of t.data) if (ok(r[c].trim())) add(D, r[c].trim(), r[n].trim(), 1, [o, h, l, e, v].map(i => num(r[i])), /X/.test(r[s] || '')); got.push('上市'); } } catch (e) { log('證交所日K 沒拿到', e.message); }
  if (!got.length) try { const j = await plain(`${TOPEN}/v1/exchangeReport/STOCK_DAY_ALL`), roc = String(+k.slice(0, 4) - 1911) + k.slice(4); if (Array.isArray(j) && j[0]?.Date === roc) { for (const r of j) if (ok(r.Code)) add(D, r.Code, r.Name, 1, [r.OpeningPrice, r.HighestPrice, r.LowestPrice, r.ClosingPrice, r.TradeVolume].map(num), false); got.push('上市(開放資料)'); } } catch (e) { log('證交所開放資料沒拿到', e.message); }
  await nap(+(E.GAP_MS ? 0 : 2500));
  try { const j = await plain(`${TPEX}/www/zh-tw/afterTrading/dailyQuotes?date=${d.replaceAll('-', '/')}&id=&response=json`), t = table(j, '代號', '收盤'), dt = String(t?.date || j.date || '').replace(/\D/g, ''); if (t && (dt === k || dt === String(+k.slice(0, 4) - 1911) + k.slice(4))) { const [c, n, v, o, h, l, e, s] = idx(t, '代號', '名稱', '成交股數', '開盤', '最高', '最低', '收盤', '漲跌'); for (const r of t.data) if (ok(r[c].trim())) add(D, r[c].trim(), r[n].trim(), 2, [o, h, l, e, v].map(i => num(r[i])), /除/.test(r[s] || '')); got.push('上櫃'); } } catch (e) { log('櫃買中心日K 沒拿到', e.message); }
  if (Object.keys(D.px).length > before || got.length) { D.src = got.join('、'); saveDay(D); log(d, '官方日K', got.join('、') || '沒有', Object.keys(D.px).length, '檔'); }
  return got.length >= 2;
}

// ---------- 富果 ----------
let next = 0, calls = 0, limited = 0;
class Stop extends Error {}
async function fugle(path) {
  for (let i = 1; ; i++) {
    const w = next - Date.now(); if (w > 0) await nap(w); next = Date.now() + GAP; calls++; let r;
    try { r = await fetch(API + path, { headers: { 'X-API-KEY': KEY, accept: 'application/json' }, signal: AbortSignal.timeout(30000) }); if (r.ok) return await r.json(); } catch (e) { if (i >= 5) throw e; await nap(3000 * i); continue; }
    if (r.status === 404) return null; if (r.status === 401) throw new Stop('富果說金鑰不對（401）。請到 GitHub 的 Secrets 重新貼一次 FUGLE_KEY'); if (r.status === 403) throw Object.assign(new Stop('富果說這把金鑰沒有權限（403）：' + (await r.text()).slice(0, 120)), { deny: 1 });
    if (i >= 8) throw new Error('HTTP ' + r.status); if (r.status === 429) { limited++; await nap(Math.min(60, +(r.headers.get('retry-after') || 0) || 5 * i) * (E.GAP_MS ? 10 : 1000)); } else await nap(3000 * i);
  }
}
// 一檔一天的全部成交，由舊到新。14:30 的盤後定價（序號 99999999）不算
async function trades(code) {
  const out = []; let date = null, tot = 0;
  for (let off = 0; ; off += 500) { const j = await fugle(`/intraday/trades/${code}?limit=500&sort=asc&offset=${off}`), a = j?.data || []; date ??= j?.date || null; for (const t of a) if (t.serial !== 99999999 && t.price > 0 && t.size > 0 && !t.isTrial) { out.push([t.price, t.size, t.serial, t.time]); if (t.volume > tot) tot = t.volume; } if (a.length < 500) break; }
  const asc = out.every((t, i) => !i || t[2] >= out[i - 1][2]); if (!asc) out.sort((p, q) => p[2] - q[2]); return { date, out, tot };
}

const seed = readJson('data/seed.json'), KNOWN = Object.fromEntries(seed.s.map(r => [r[0], { to: r[4] }])), ok = c => KNOWN[c] || /^[1-9]\d{3}$/.test(c) && !/^91/.test(c);
// 0. GitHub 的排程常常晚 30～75 分鐘才開始，所以提早排（update.yml）。收盤前就開始的，等到 13:36 再抓：13:30 收盤，暫緩收盤的到 13:33
const W = d => new Date(serial(d) * 864e5).getUTCDay(), CLOSE = 1336;
if (E.WAIT && KEY) { const t = taipei(); if (W(t.day) % 6 && t.hm >= 1100 && t.hm < CLOSE) { let p = null; try { p = await fugle('/intraday/trades/2330?limit=1'); } catch (e) { log('問不到今天有沒有開盤', e.message); } if (p?.date === t.day) { log(t.text, '今天有開盤，等到 13:36 再抓'); while (taipei().hm < CLOSE) await nap(E.GAP_MS ? 5 : 2e4); } else log('今天沒有開盤，不用等'); } }

const T = taipei(), DAYS = () => [...new Set([...seed.days.map(ymd), ...savedDays()])].sort(), closed = d => d < T.day || T.hm >= 1335;
log('開始', T.text, KEY ? '有金鑰' : '沒有金鑰');

// 1. 補上還沒有的官方日K（最多往回 12 天）
const whole = d => { const D = loadDay(d); return /上市/.test(D.src || '') && /上櫃/.test(D.src || ''); };
// 官方日K 不齊的平日都再問一次，假日問了會是空的
const wanted = () => { const T = taipei(), out = []; for (let s = Math.max(seed.days.at(-1) + 1, serial(T.day) - 12); s <= serial(T.day); s++) { const d = ymd(s); if (W(d) % 6 && (d < T.day || T.hm >= 1400) && !whole(d)) out.push(d); } return out; };
for (const d of wanted()) await official(d);

// 抓一檔的逐筆，算好作手放進 D。回傳 1 好了、0 沒有成交、-1 口數對不上。seen 記最後一筆的價格，之後跟官方收盤價對
const seen = {}; let MIN = {}, fresh5 = 0;
async function take(D, c) { const q = await trades(c); if (!q.out.length || q.date !== D.d) return 0; const f = tickFlow(q.out); if (q.tot && Math.abs(q.tot - f.v) > Math.max(2, q.tot * .003)) return -1; D.t[c] = [r2(f.a), r2(f.b), f.p0, f.e, 2]; seen[c] = f.c; MIN[c] = packMin(fiveMin(q.out)); fresh5++; if (!D.px[c]) { D.px[c] = [f.o, f.h, f.l, f.c, Math.round(f.v)]; (D.fx ??= {})[c] = 1; } return 1; }

let note = '';
if (KEY) try {
  // 2. 最近一個交易日的每一筆成交。只有當天拿得到，所以先做
  const probe = await fugle('/intraday/trades/2330?limit=1'), d = probe?.date; log('富果最近的交易日', d);
  if (d && closed(d)) {
    MIN = loadMin(d); const D = loadDay(d), px = Object.keys(D.px), all = [...new Set([...Object.keys(KNOWN), ...px.filter(ok)])], to = c => D.px[c] ? D.px[c][3] * D.px[c][4] / 10 : KNOWN[c]?.to || 0, sure = whole(d), todo = all.filter(c => (D.t[c]?.[4] !== 2 || !MIN[c]) && (!sure || D.px[c])).sort((a, b) => to(b) - to(a)); let n = 0, bad = [], none = 0;
    log(d, '要抓逐筆的', todo.length, '檔');
    for (const c of todo) {
      if (left() < 6e4) { log('時間快到了，剩下的下一次再抓'); break; } let r; try { r = await take(D, c); } catch (e) { if (e instanceof Stop) throw e; r = -1; }
      if (r < 0) bad.push(c); else if (!r) none++; else if (++n % 100 === 0) { saveDay(D); saveMin(d, MIN); log(`${n} 檔，呼叫 ${calls} 次，被限速 ${limited} 次`); } }
    saveDay(D); if (fresh5) saveMin(d, MIN); log(d, '逐筆完成', n, '檔，沒有成交', none, '檔，對不上或失敗', bad.length, '檔', bad.slice(0, 20).join(' '));
    for (const k in down) delete down[k]; for (const x of wanted()) await official(x);
    // 收盤後馬上抓的話，抓完時官方日K 可能還沒公布：每 3 分鐘問一次，最晚到 15:30，之後交給下一次
    while (d === taipei().day && !whole(d) && taipei().hm < 1530 && left() > 12e5) { log('官方日K 還沒齊，3 分鐘後再問'); await nap(E.GAP_MS ? 30 : 18e4); for (const k in down) delete down[k]; await official(d); }
    // 對官方日K：最後一筆的價格要等於收盤價，有成交的都要有逐筆。不是的（還沒收完就抓、剛上市、剛剛失敗的）再抓一次
    if (todo.length) { const X = loadDay(d), real = Object.keys(X.px).filter(c => ok(c) && !X.fx[c]), off = c => X.t[c]?.[4] !== 2 || seen[c] != null && Math.abs(X.px[c][3] - seen[c]) > 1e-6, L = real.filter(off); if (L.length > 200) console.log('::warning::' + `${d} 有 ${L.length} 檔跟官方日K 不同，太多了，先不重抓`); else for (const c of L) { if (left() < 6e4) break; try { await take(X, c); } catch (e) { if (e instanceof Stop) throw e; } } if (L.length) { saveDay(X); saveMin(d, MIN); } log(d, '對官方日K', real.length, '檔，不對的', L.length, '檔，再抓之後還是不對', L.filter(off).length, '檔', L.filter(off).slice(0, 20).join(' ')); }
    // 除權息那天，第一筆要跟參考價比
    const X = loadDay(d); for (const c of Object.keys(X.ex || {})) if (X.t[c]?.[4] === 2 && !X.ref?.[c] && left() > 3e4) { const j = await fugle(`/intraday/ticker/${c}`); if (j?.referencePrice > 0 && j.date === d) (X.ref ??= {})[c] = j.referencePrice; } saveDay(X);
  }
  // 3. 這一期裡還沒有逐筆的日子，用 1 分K 估
  const days = DAYS(), cal = TRAP.calendar(days.map(serial)), last = days.at(-1), P = days.filter(x => cal(serial(x)) === cal(serial(last)) && savedDays().includes(x) && (x < T.day || T.hm >= 1640)), F = Object.fromEntries(P.map(x => [x, loadDay(x)])), prevDay = days[days.indexOf(P[0]) - 1], sc = seedClose(prevDay), need = {};
  for (const x of P) for (const c of Object.keys(F[x].px)) if (ok(c) && !(F[x].t[c]?.[4] >= 1)) (need[c] ??= []).push(x);
  const L = Object.keys(need).sort((a, b) => (KNOWN[b]?.to || 0) - (KNOWN[a]?.to || 0)); if (L.length) log('用 1 分K 補', L.length, '檔', P[0], '~', P.at(-1)); let n = 0, miss = 0;
  for (const c of L) {
    if (left() < 6e4) { log('時間快到了，剩下的下一次再補'); break; } let j; try { j = await fugle(`/historical/candles/${c}?timeframe=1&sort=asc&from=${need[c][0]}&to=${need[c].at(-1)}`); } catch (e) { if (e.deny) { note = '這把金鑰不能抓 1 分K，沒有逐筆的日子先空著'; break; } if (e instanceof Stop) throw e; miss++; continue; }
    const by = {}; for (const b of j?.data || []) (by[String(b.date).slice(0, 10)] ??= []).push(b);
    for (const x of need[c]) { const i = P.indexOf(x), pc = i > 0 ? P.slice(0, i).reverse().map(y => F[y].px[c]?.[3]).find(Boolean) ?? sc[c] : sc[c], B = (by[x] || []).sort((a, b) => a.date < b.date ? -1 : 1); if (!B.length) { miss++; continue; } const f = minuteFlow(B, pc ?? null); F[x].t[c] = [f.a, 0, 0, f.e, 1]; }
    if (++n % 200 === 0) { for (const x of P) saveDay(F[x]); log('已補', n, '檔'); } }
  if (L.length) { for (const x of P) saveDay(F[x]); log('1 分K 補完', n, '檔，沒有資料', miss); }
} catch (e) { if (!(e instanceof Stop)) throw e; note = e.message; console.error('::error::' + note); } else note = '還沒設定富果金鑰（FUGLE_KEY）';
function seedClose(d) { const i = seed.days.indexOf(serial(d)), o = {}; for (const [c, , , , , un, text] of seed.s) { let p = 0, k = 0, v = null; for (const s of text.split(';')) { if (s[0] === '#') { k += +s.slice(1); continue; } if (s !== '-') { p += +s.slice(0, s.indexOf(',')); if (k <= i) v = p * un / 100; } k++; } if (v != null) o[c] = v; } return o; }
const fs = await import('fs'); fs.writeFileSync(new URL('../data/run.json', import.meta.url), JSON.stringify({ at: taipei().text, note: [changed, note].filter(Boolean).join('；'), calls, limited }) + '\n'); log('結束，呼叫', calls, '次', note);
