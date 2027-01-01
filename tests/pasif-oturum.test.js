// 1 Ocak 2027 (Pusula PUS-03'ün türdeşi): pasife alınan kişi yeniden etkinleşince eski oturumu geçerli kalmamalı; arada istek yapsa da yapmasa da.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, kok } from '../server/config.js';
import { openStore } from '../server/store.js';
import { createApp, pinTanimla } from '../server/app.js';
import { anaVeriKaynagi } from '../server/ana-veri.js';

const SEF = 'K-EYILDIRIM', OP = 'K-O01', OTEKI = 'K-O02', PIN = '135790';
async function kur(t, env = {}) {
  const saat = { an: Date.parse('2026-12-28T10:00:00+03:00') };
  const config = loadConfig({ MOD: 'kurum', GIRIS: 'kisi', SITE_SIFRESI: '', DATA_DIR: mkdtempSync(join(tmpdir(), 'nabiz-pasif-')), APP_URL: 'https://nabiz.ornek.test/', ...env });
  assert.deepEqual(config.errors, []);
  const store = openStore(join(config.dataDir, 'n.db')), liste = structuredClone(anaVeriKaynagi({ store, ariza: { acik: false }, kok }).al());
  const defter = { kapali: false };
  const ariza = { acik: true, yazabilir: false, anaVeriler: async () => { if (defter.kapali) throw new Error('ulaşılamadı'); return structuredClone(liste); } };
  const kaynak = () => anaVeriKaynagi({ store, ariza, kok, kurum: true, simdi: () => saat.an });
  let ana = kaynak();
  await ana.yenile();
  const app = createApp({ config, store, ana: () => ana.al(), ariza, analiz: { acik: false }, simdi: () => saat.an });
  const s = createServer(app.handle); await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => s.close(r)));
  const tarayici = () => {
    const cerez = new Map();
    return async (yol, govde, ek = {}) => {
      const r = await fetch(`http://127.0.0.1:${s.address().port}${yol}`, { method: govde ? 'POST' : 'GET', body: govde && JSON.stringify(govde), headers: { cookie: [...cerez].map((x) => x.join('=')).join('; '), ...(govde ? { 'content-type': 'application/json' } : {}), ...ek } });
      for (const c of r.headers.getSetCookie()) cerez.set(...c.split(';')[0].split(/=(.*)/s, 2));
      return { durum: r.status, v: await r.json() };
    };
  };
  for (const k of [OP, OTEKI, SEF]) pinTanimla(store, k, PIN, saat.an);
  const gir = async (kisi) => { const b = tarayici(); assert.equal((await b('/v1/giris', { kisi, pin: PIN })).durum, 200); return b; };
  return { saat, store, app, liste, defter, tarayici, gir, yenile: () => ana.yenile(), yenidenAc: () => { ana = kaynak(); }, kisi: (kod) => liste.kisiler.find((k) => k.kod === kod) };
}
/** Kişinin veritabanında kalan oturum satırı var mı (bakarken siler). */
const kalan = (k, kod) => k.store.oturumAyikla(k.liste.kisiler.map((x) => ({ ...x, pasif: x.kod === kod })));
const durum = async (b) => (await b('/v1/etiket')).durum;

test('kapat-aç, arada istek yok: eski oturum geçmez, PIN ile yeniden girilir; öteki kişinin oturumu sürer', async (t) => {
  const k = await kur(t), a = await k.gir(OP), a2 = await k.gir(OP), b = await k.gir(OTEKI);
  k.kisi(OP).pasif = true; await k.yenile();
  assert.equal(kalan(k, OP), 0, 'kapanma görülür görülmez silinir, sonraki okumaya kalmaz');
  k.kisi(OP).pasif = false; await k.yenile();
  assert.deepEqual([await durum(a), await durum(a2), await durum(b)], [401, 401, 200]);
  assert.equal((await a('/v1/baslangic')).v.giris, true, 'giriş ekranı açılır');
  assert.equal(await durum(await k.gir(OP)), 200);
  for (let i = 0; i < 3; i++) await k.yenile();
  assert.equal(await durum(b), 200, 'sıradan yenileme kimseyi çıkarmaz');
});

test('kapat-aç, pasifken istek var ama liste yenilenmeden reddedildi: satır silinir', async (t) => {
  const k = await kur(t), a = await k.gir(OP);
  k.kisi(OP).ayrilis = '2026-12-28'; await k.yenile();   // ayrılış günü: hâlâ çalışır
  assert.equal(await durum(a), 200);
  k.saat.an = Date.parse('2026-12-28T21:30:00+03:00');
  const gece = await k.gir(OP);
  k.saat.an = Date.parse('2026-12-29T00:30:00+03:00');   // gün değişti, liste yenilenmedi
  assert.equal(await durum(gece), 401);
  assert.equal(kalan(k, OP), 0, 'reddeden istek satırı da siler');
  delete k.kisi(OP).ayrilis; await k.yenile();
  assert.equal(await durum(gece), 401);
});

test('ayrılış günü geçince istek ve yeni liste olmadan da saatlik bakım oturumu kapatır', async (t) => {
  const k = await kur(t);
  k.kisi(OP).ayrilis = '2026-12-28'; await k.yenile();
  k.saat.an = Date.parse('2026-12-28T21:30:00+03:00');
  const a = await k.gir(OP), b = await k.gir(OTEKI);
  k.defter.kapali = true;
  k.saat.an = Date.parse('2026-12-29T00:30:00+03:00');
  k.app.bakim();
  assert.equal(kalan(k, OP), 0, 'satır zaten silinmiş');
  assert.deepEqual([await durum(a), await durum(b)], [401, 200]);
});

test('önceki sürümden kalan oturum: son okunan listede pasif olan kişi, ilk yeni liste etkin gelse de eski oturumla giremez', async (t) => {
  const k = await kur(t), a = await k.gir(OP);
  k.kisi(OP).pasif = true;
  k.store.metaYaz('ana_veri', JSON.stringify(k.liste));   // eski sürüm listeyi yazmış, oturuma dokunmamış
  k.yenidenAc();
  k.kisi(OP).pasif = false; await k.yenile();
  assert.equal(await durum(a), 401);
});

test('listeden çıkan kişinin oturumu kapanır; Arıza Defteri kapalıysa ya da liste boşsa kimse çıkarılmaz', async (t) => {
  const k = await kur(t), a = await k.gir(OP), b = await k.gir(OTEKI);
  k.defter.kapali = true; await k.yenile();
  assert.deepEqual([await durum(a), await durum(b)], [200, 200]);
  assert.deepEqual([k.store.oturumAyikla([]), k.store.oturumAyikla(undefined)], [0, 0]);
  assert.equal(await durum(a), 200);
  k.defter.kapali = false;
  const eski = k.kisi(OP); k.liste.kisiler.splice(k.liste.kisiler.indexOf(eski), 1); await k.yenile();
  k.liste.kisiler.push(eski); await k.yenile();
  assert.deepEqual([await durum(a), await durum(b)], [401, 200]);
});

test('ortak giriş: mühendislik yöneticisinin PIN doğrulaması kapat-aç ve PIN yenilemede düşer, ortak oturum sürer', async (t) => {
  const k = await kur(t, { GIRIS: 'site', SITE_SIFRESI: 'pasif-testi-site-sifresi' }), a = k.tarayici();
  assert.equal((await a('/v1/giris', { sifre: 'pasif-testi-site-sifresi' })).durum, 200);
  const dogrula = async () => assert.equal((await a('/v1/sef-pin', { kisi: SEF, pin: PIN })).durum, 200);
  const acik = async () => !(await a('/v1/ozet', undefined, { 'x-nabiz-kisi': SEF })).v.sefPin;
  assert.equal(await acik(), false);
  await dogrula(); assert.equal(await acik(), true);
  k.kisi(SEF).pasif = true; await k.yenile();
  k.kisi(SEF).pasif = false; await k.yenile();
  assert.equal(await acik(), false);
  await dogrula(); pinTanimla(k.store, SEF, PIN, k.saat.an);
  assert.equal(await acik(), false, 'PIN yenilenince');
  assert.equal(await durum(a), 200);
});
