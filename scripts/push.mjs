// 手機通知（Web Push）：內容用手機自己的鑰匙加密，中間的 Apple、Google 看不到。照 RFC 8291 和 RFC 8292 寫，不用另外裝套件
import fs from 'fs'; import crypto from 'crypto'; import { has, at } from './lib.mjs'; import { seal, unseal } from './lock.mjs';
const FILE = 'data/push.bin', SITE = 'https://rexliu0126.github.io/stock-lines/', b64 = b => Buffer.from(b).toString('base64url'), raw = s => Buffer.from(s, 'base64url');
// 存檔：pub、jwk 是發信人的鑰匙，subs 是每支手機 {e 地址, p, a 手機的鑰匙, at}
export function loadPush() {
  if (has(FILE)) try { return JSON.parse(unseal(fs.readFileSync(at(FILE)))); } catch (e) {}
  const jwk = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' }); return { pub: b64(Buffer.concat([Buffer.from([4]), raw(jwk.x), raw(jwk.y)])), jwk, subs: [], fresh: true };
}
export const savePush = P => { delete P.fresh; fs.writeFileSync(at(FILE), seal(JSON.stringify(P))); };
export function encrypt({ p, a }, text, test) {
  const e = crypto.createECDH('prime256v1'); if (test) e.setPrivateKey(test.key); else e.generateKeys();
  const ua = raw(p), me = e.getPublicKey(), hk = (ikm, salt, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, n)), ikm = hk(e.computeSecret(ua), raw(a), Buffer.concat([Buffer.from('WebPush: info\0'), ua, me]), 32), salt = test?.salt ?? crypto.randomBytes(16);
  const c = crypto.createCipheriv('aes-128-gcm', hk(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), hk(ikm, salt, 'Content-Encoding: nonce\0', 12)), head = Buffer.alloc(5); head.writeUInt32BE(4096); head[4] = me.length;
  return Buffer.concat([salt, head, me, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}
export function signed(P, aud, now = Date.now()) { const h = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' + b64(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 43200, sub: SITE })); return h + '.' + b64(crypto.sign('sha256', Buffer.from(h), { key: crypto.createPrivateKey({ key: P.jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' })); }
// 發給每一支手機。回傳成功幾支；地址已經失效（404、410）的手機順便刪掉
export async function send(P, msg, only) {
  let ok = 0; for (const s of only ?? [...P.subs]) try {
    const r = await fetch(s.e, { method: 'POST', headers: { TTL: '43200', Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: `vapid t=${signed(P, new URL(s.e).origin)}, k=${P.pub}` }, body: encrypt(s, JSON.stringify(msg)), signal: AbortSignal.timeout(20000) });
    if (r.ok) ok++; else { console.log('::warning::通知沒送到：' + r.status + ' ' + (await r.text()).slice(0, 120)); if (r.status === 404 || r.status === 410) P.subs = P.subs.filter(x => x.e !== s.e); }
  } catch (e) { console.log('::warning::通知沒送到：' + e.message); } return ok;
}
