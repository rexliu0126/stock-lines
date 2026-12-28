// 公開的 GitHub 上不能直接放富果算出來的資料，所以存檔前都用網頁密碼（PAGE_PASSWORD）加密
import fs from 'fs'; import zlib from 'zlib'; import crypto from 'crypto';
const at = p => new URL('../' + p, import.meta.url), PASS = (process.env.PAGE_PASSWORD || '').normalize('NFKC').trim(), FILE = 'data/lock.json', ITER = 600000;
export const problem = !PASS ? '還沒設定網頁密碼。到 GitHub 的 Settings → Secrets and variables → Actions，新增 PAGE_PASSWORD' : PASS.length < 8 ? '網頁密碼太短，PAGE_PASSWORD 至少要 8 個字' : '';
let KEY = null, L = null;
const derive = salt => crypto.pbkdf2Sync(PASS, Buffer.from(salt, 'base64'), ITER, 32, 'sha256');
const raw = (key, buf) => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv); return Buffer.concat([iv, c.update(buf), c.final(), c.getAuthTag()]); };
const unraw = (key, buf) => { const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12)); d.setAuthTag(buf.subarray(-16)); return Buffer.concat([d.update(buf.subarray(12, -16)), d.final()]); };
const CHANGED = '網頁密碼換過了，之前抓的逐筆打不開，這一期改用 1 分K 重算', today = () => new Date().toISOString().slice(0, 10);
const fresh = changed => { const salt = crypto.randomBytes(16).toString('base64'); KEY = derive(salt); L = { salt, iter: ITER, check: raw(KEY, Buffer.from('stock-lines')).toString('base64'), ...(changed && { changed }) }; fs.writeFileSync(at(FILE), JSON.stringify(L) + '\n'); };
// 第一次會產生一份新的鎖。密碼換過的話，舊的作手打不開，只能重來：刪掉舊檔，之後用 1 分K 補
export function unlock() {
  if (problem) throw new Error(problem); if (KEY) return '';
  if (!fs.existsSync(at(FILE))) { fresh(); return ''; } L = JSON.parse(fs.readFileSync(at(FILE), 'utf8')); KEY = derive(L.salt);
  try { if (unraw(KEY, Buffer.from(L.check, 'base64')).toString() === 'stock-lines') return L.changed === today() ? CHANGED : ''; } catch (e) {}
  for (const f of fs.readdirSync(at('data/day/'))) if (f.endsWith('.bin')) fs.rmSync(at('data/day/' + f)); for (const f of ['tx', 'push', 'past']) fs.rmSync(at(`data/${f}.bin`), { force: true }); fresh(today()); return CHANGED;
}
export const seal = text => { unlock(); return raw(KEY, zlib.gzipSync(text, { level: 9 })); }, unseal = buf => { unlock(); return zlib.gunzipSync(unraw(KEY, buf)).toString('utf8'); };
export const lockInfo = v => { unlock(); const { changed, ...rest } = L; return { ...rest, v }; };
// 手機開通知時，網頁用同一把鑰匙把手機的收件地址加密，放進 ntfy.sh 的暫存信箱，更新時再來拿。信箱名字也是從鑰匙算出來的
export const mailbox = () => { unlock(); return 'sl' + crypto.createHash('sha256').update(Buffer.concat([KEY, Buffer.from('relay')])).digest('hex').slice(0, 40); }, openMail = s => { unlock(); return unraw(KEY, Buffer.from(s, 'base64')).toString('utf8'); };
