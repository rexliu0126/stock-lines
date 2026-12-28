// 收通知。網頁關著也會執行。使用者挑的股票存在這支手機裡（KEEP 的 watch），不會傳出去
const KEEP = 'stock-lines', box = async (k, d) => { try { return await (await (await caches.open(KEEP)).match(k)).json(); } catch (e) { return d; } }, put = async (k, v) => (await caches.open(KEEP)).put(k, new Response(JSON.stringify(v)));
const num = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }), side = s => s === 1 ? ['空方套牢', '做多'] : ['多方套牢', '做空'];
async function text(m) {
  if (m.k === 'hi') return ['通知開好了', '之後出現新的空方套牢或多方套牢，會從這裡跳出來。', './'];
  if (m.k === 't') { const one = m.x[0], [t, w] = side(one[1]), same = m.x.every(x => x[1] === one[1]); return [same ? `台指期日K 出現${t}，規則上標${w}` : '台指期日K 出現套牢', m.x.map(([name, s, y, c]) => `${name}：${m.d} 收 ${num(c)}，${side(s)[0]} ${num(y)}`).join('\n'), './#TX']; }
  const watch = await box('watch', {}), list = (s, k) => (s || '').split(',').filter(Boolean).map(x => x.split(':')).filter(([c]) => watch[c]).map(([c, y]) => ({ c, t: `${watch[c]} ${side(k)[0]}${y ? ' ' + num(y) : ''}` })), mine = [...list(m.a, 1), ...list(m.b, -1)], all = `新空套 ${m.n[0]} 檔、新多套 ${m.n[1]} 檔`;
  if (mine.length) return [mine.length === 1 ? mine[0].t : `你挑的股票有 ${mine.length} 檔出現套牢`, (mine.length === 1 ? '' : mine.map(x => x.t).join('\n') + '\n') + `${m.d} 全部：${all}`, mine.length === 1 ? './#' + mine[0].c : './#GROUPS'];
  return [`${m.d} 個股：${all}`, [m.ta?.length && '空套成交最多：' + m.ta.join('、'), m.tb?.length && '多套成交最多：' + m.tb.join('、')].filter(Boolean).join('\n') || '今天沒有新的套牢。', './#GROUPS'];
}
self.addEventListener('install', () => self.skipWaiting()); self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => e.waitUntil((async () => { let m = {}; try { m = e.data.json(); } catch (x) {} let t; try { t = await text(m); } catch (x) { t = ['套牢線更新了', '打開看看今天新的套牢。', './']; } await put('got', { t: Date.now() }).catch(() => {}); await self.registration.showNotification(t[0], { body: t[1], icon: 'icon-192.png', tag: m.k + (m.d || ''), lang: 'zh-Hant', data: { u: new URL(t[2], self.registration.scope).href } }); })()));
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil((async () => { const u = e.notification.data?.u || self.registration.scope, w = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))[0]; if (w) { w.postMessage({ go: new URL(u).hash }); return w.focus(); } return self.clients.openWindow(u); })()); });
