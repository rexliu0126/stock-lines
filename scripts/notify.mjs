// node scripts/notify.mjs hello　收新開通知的手機，馬上跳一則測試通知
// node scripts/notify.mjs send 　先做一次 hello，今天有新的套牢就通知（build.mjs 會把今天的結果寫在 news.json）
import fs from 'fs'; import { at, has, serial, taipei, readJson } from './lib.mjs'; import { problem, mailbox, openMail } from './lock.mjs'; import { loadPush, savePush, send } from './push.mjs';
const RELAY = process.env.RELAY || 'https://ntfy.sh/', SENT = 'data/sent.json', log = (...a) => console.log('通知', ...a);

async function hello(P) {
  const r = await fetch(`${RELAY}${mailbox()}/json?poll=1&since=12h`, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('信箱 ' + r.status); const mail = {}; let dirty = P.fresh;
  // 打不開的信不是這個網頁寄的，跳過
  for (const line of (await r.text()).split('\n').filter(Boolean)) try { const m = JSON.parse(line); if (m.event !== 'message') continue; const s = JSON.parse(openMail(m.message)); if (/^https:\/\//.test(s.e) || process.env.RELAY) mail[s.e] = { ...s, at: m.time }; } catch (e) {}
  for (const s of Object.values(mail)) { if (P.subs.find(x => x.e === s.e)?.at >= s.at) continue; P.subs = P.subs.filter(x => x.e !== s.e).concat(s).slice(-10); dirty = true; log('收到一支手機，測試通知', await send(P, { k: 'hi' }, [s]) ? '送出了' : '沒送到'); }
  if (dirty) savePush(P); log('目前', P.subs.length, '支手機');
}

// 一則通知最多 4 KB。檔數太多時只放代號，不放價位
const full = L => L.map(([c, , y]) => `${c}:${y}`).join(','), bare = L => { let t = ''; for (const [c] of L) { if (t.length + c.length > 1640) break; t += (t && ',') + c; } return t; }, top = L => L.filter(x => x[3]).slice(0, 3).map(x => x[1]);
async function news(P) {
  // 哪一天發過了記在 data/sent.json，同一天再更新也不會重複跳。只發今天和昨天的，太舊的不發
  const N = has('news.json') ? readJson('news.json') : {}, sent = has(SENT) ? readJson(SENT) : {}, phones = P.subs.length, today = serial(taipei().day), md = d => d.slice(5).replace('-', '/'); let dirty = false;
  const once = async (key, d, msg) => { if (!d || today - serial(d) > 1 || sent[key] === d) return; const ok = msg ? await send(P, msg) : 0; if (msg) log(key === 'stock' ? '個股' : '台指期', md(d), ok, '支'); if (ok || !msg || !phones) { sent[key] = d; dirty = true; } };
  const S = N.stock, F = N.tx; if (S?.ok) { const pack = full(S.st).length + full(S.bt).length < 3300 ? full : bare; await once('stock', S.d, { k: 's', d: md(S.d), n: S.n, a: pack(S.st), b: pack(S.bt), ta: top(S.st), tb: top(S.bt) }); }
  if (F) await once('tx', F.d, F.x.length ? { k: 't', d: md(F.d), x: F.x } : null);
  if (dirty) fs.writeFileSync(at(SENT), JSON.stringify(sent) + '\n'); else log('沒有新的要通知'); if (P.subs.length !== phones) savePush(P);
}

if (problem) { console.error('::error::' + problem); process.exit(1); }
const P = loadPush(); try { try { await hello(P); } catch (e) { if (process.argv[2] !== 'send') throw e; console.log('::warning::通知：' + e.message); } if (process.argv[2] === 'send') await news(P); } catch (e) { console.log('::warning::通知：' + e.message); if (P.fresh) savePush(P); }
