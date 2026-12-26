// 19 Aralık 2026 kararları (tur 2 soruları; Yusuf). Her test eski kodda kırmızıydı.
//   1. Ağ başına PIN sınırına takılan istekte doğru PIN yine kabul edilir; kişi başı sınır (5 / 15 dk) korunur.
//   2. Ortak girişte (MOD=kurum, GIRIS=site) şefe özel yazma işleri (atama, aşama: onay/ret, tanım, gönderim kişisi)
//      şefin 15 dakikalık PIN doğrulamasını ister. Kurum kipinde varsayılan GIRIS=kisi.
//   3. Nabız Analiz'in donguDisi alanı Bakım ekranında yazılır ("47 arıza (2'si ilk bakımdan önce, hesaba girmedi)").
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, kok } from '../server/config.js';
import { openStore } from '../server/store.js';
import { createApp, pinTanimla } from '../server/app.js';
import { anaVeriKaynagi } from '../server/ana-veri.js';
import { arizaDefteriIstemcisi } from '../server/entegrasyon.js';
import { ornekGecmis } from '../src/cekirdek/ornek.js';
import { anMs } from '../src/cekirdek/zaman.js';

const SIMDI = anMs('2026-11-24', 10, 30);
const SIFRE = 'kurum-sifresi-uzun-1';

function ikiSefli() {
  const v = JSON.parse(readFileSync(join(kok, 'veri', 'ana-veriler.json'), 'utf8'));
  v.kisiler.push({ kod: 'K-DKARACA', ad: 'Deniz Karaca', rol: 'sef', vardiya: 2, uzmanlik: {} });
  return v;
}
async function kur(ek = {}) {
  const config = loadConfig({ MOD: 'demo', DATA_DIR: mkdtempSync(join(tmpdir(), 'nabiz-k19-')), APP_URL: 'https://nabiz.ornek.test/', ...ek });
  assert.deepEqual(config.errors, []);
  const store = openStore(join(config.dataDir, 'n.db'));
  // İkinci mühendislik yöneticisi (19 Aralık 2026: şef rolü vardiya amirlerinden tek kişiye geçti); "başka şefin koduyla
  // aşılamaz" denemesi için kurumda iki kişi gerekir.
  store.metaYaz('ana_veri', JSON.stringify(ikiSefli()));
  const ariza = arizaDefteriIstemcisi({});
  const ana = anaVeriKaynagi({ store, ariza, kok });
  const app = createApp({ config, store, ana: ana.al, ariza, simdi: () => SIMDI });
  app.ornekKaynagi(() => ornekGecmis(ana.al(), SIMDI));
  const server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const adres = `http://127.0.0.1:${server.address().port}`;
  const tarayici = () => {
    const cerez = new Map();
    return async (yol, o = {}) => {
      const headers = { ...(o.headers || {}) };
      if (cerez.size) headers.cookie = [...cerez].map(([k, v]) => `${k}=${v}`).join('; ');
      if (o.json) { headers['content-type'] = 'application/json'; o.body = JSON.stringify(o.json); }
      const r = await fetch(adres + yol, { method: o.method || (o.body ? 'POST' : 'GET'), headers, body: o.body });
      for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const [k, v] = kv.split('='); if (v) cerez.set(k, v); else cerez.delete(k); }
      return { durum: r.status, govde: (r.headers.get('content-type') || '').includes('json') ? await r.json() : null };
    };
  };
  return { tarayici, store, config, kapat: () => new Promise((r) => server.close(r)) };
}

// --- 1. Ağ başına PIN sınırı -----------------------------------------------------------------------------------------
test('PIN girişi: ağ sınırı (20 yanlış) dolunca doğru PIN yine girer; yanlış PIN 429; kişi başı sınır korunur', async () => {
  const { tarayici, store, kapat } = await kur({ MOD: 'kurum', GIRIS: 'kisi' });
  try {
    for (const [k, p] of [['K-O01', '135790'], ['K-O02', '246801'], ['K-O03', '112233'], ['K-O04', '445566'], ['K-O05', '778899'], ['K-O06', '102938']]) pinTanimla(store, k, p);
    const a = tarayici();
    // Aynı ağdan (NAT) 5 kişi 4'er yanlış: ağ sınırı (20) dolar, kişi sınırı (5) dolmaz
    for (const k of ['K-O01', 'K-O02', 'K-O03', 'K-O04', 'K-O05']) for (let i = 0; i < 4; i++) assert.equal((await a('/v1/giris', { json: { kisi: k, pin: '000000' } })).durum, 401);
    const y = await a('/v1/giris', { json: { kisi: 'K-O06', pin: '000000' } });
    assert.equal(y.durum, 429, 'ağ sınırında yanlış PIN reddedilir');
    const d = await tarayici()('/v1/giris', { json: { kisi: 'K-O02', pin: '246801' } });
    assert.equal(d.durum, 200, 'ağ sınırında doğru PIN girer (vardiya başı kilitlenmesi yok)');
    // Kişi başı sınır: K-O01'in 4 yanlışı var; 5. yanlış kişiyi kilitler, artık doğru PIN de girmez
    assert.equal((await a('/v1/giris', { json: { kisi: 'K-O01', pin: '000001' } })).durum, 429);
    const kilit = await a('/v1/giris', { json: { kisi: 'K-O01', pin: '135790' } });
    assert.equal(kilit.durum, 429, 'kişi başı sınır doğru PIN\'i de bekletir');
    assert.match(kilit.govde.hata, /kişi/);
  } finally { await kapat(); }
});

test('ortak girişte şef PIN adımı: ağ sınırı dolunca şefin doğru PIN\'i yine geçer', async () => {
  const { tarayici, store, kapat } = await kur({ MOD: 'kurum', GIRIS: 'site', SITE_SIFRESI: SIFRE });
  try {
    pinTanimla(store, 'K-EYILDIRIM', '246801');
    const a = tarayici();
    assert.equal((await a('/v1/giris', { json: { sifre: SIFRE } })).durum, 200);
    for (let i = 0; i < 20; i++) await tarayici()('/v1/giris', { json: { sifre: 'yanlis-sifre' } });
    assert.equal((await a('/v1/sef-pin', { json: { kisi: 'K-EYILDIRIM', pin: '000000' } })).durum, 429);
    assert.equal((await a('/v1/sef-pin', { json: { kisi: 'K-EYILDIRIM', pin: '246801' } })).durum, 200);
    // Ortak site şifresinde kişi başı sınır yok: ağ sınırı dolunca doğru şifre de bekler (değişmedi)
    assert.equal((await tarayici()('/v1/giris', { json: { sifre: SIFRE } })).durum, 429);
  } finally { await kapat(); }
});

// --- 2. Ortak girişte şefe özel yazma işleri --------------------------------------------------------------------------
test('ortak girişte şefe özel yazma (atama, onay/ret, tanım) şefin PIN doğrulamasını ister; başka şefin koduyla aşılamaz', async () => {
  const { tarayici, store, kapat } = await kur({ MOD: 'kurum', GIRIS: 'site', SITE_SIFRESI: SIFRE });
  try {
    pinTanimla(store, 'K-EYILDIRIM', '246801');
    const a = tarayici();
    assert.equal((await a('/v1/giris', { json: { sifre: SIFRE } })).durum, 200);
    const e = await a('/v1/etiket', { json: { yineDeAc: true, ekipman: 'FL-01', renk: 'kirmizi', aciklama: 'hortum sızıyor', kisi: 'K-O01' } });
    assert.equal(e.durum, 201);
    const ata = await a(`/v1/etiket/${e.govde.id}/ata`, { json: { kisi: 'K-EYILDIRIM', sorumlu: 'K-MKAYA' } });
    assert.equal(ata.durum, 403, 'telefonda şef seçmek atamaya yetmez');
    assert.equal(ata.govde.kod, 'sef_pin');
    const liste = (await a('/v1/baslangic')).govde.kontrolListeleri.forklift;
    const tanim = await a('/v1/tanimlar/kontrol', { json: { kisi: 'K-EYILDIRIM', tip: 'forklift', liste } });
    assert.equal(tanim.durum, 403);
    assert.equal((await a('/v1/tanimlar/kontrol/varsayilan', { json: { kisi: 'K-EYILDIRIM', tip: 'forklift' } })).durum, 403);
    assert.equal((await a('/v1/tanimlar/kontrol/ice', { json: { kisi: 'K-EYILDIRIM', csv: 'Tip;Madde\nforklift;Ayna temiz' } })).durum, 403);
    // Teknisyen kendi işini yapmaya devam eder (şef PIN'i istenmez): sorumlusuz etiketi kendine alır, kapatır
    assert.equal((await a(`/v1/etiket/${e.govde.id}/ata`, { json: { kisi: 'K-MKAYA', sorumlu: 'K-MKAYA' } })).durum, 200);
    assert.equal((await a(`/v1/etiket/${e.govde.id}/kapat`, { json: { kisi: 'K-MKAYA', not: 'hortum değişti' } })).durum, 200);
    // Onay/ret şef adına: PIN'siz 403
    const b = await a('/v1/etiket', { json: { yineDeAc: true, ekipman: 'FL-02', renk: 'kirmizi', aciklama: 'fren zayıf', kisi: 'K-O01' } });
    assert.equal((await a(`/v1/etiket/${b.govde.id}/ata`, { json: { kisi: 'K-SAYDIN', sorumlu: 'K-SAYDIN' } })).durum, 200);
    const bk = await a(`/v1/etiket/${b.govde.id}/kapat`, { json: { kisi: 'K-SAYDIN', not: 'balata değişti' } });
    assert.equal(bk.durum, 200, JSON.stringify(bk.govde));
    assert.equal((await a(`/v1/etiket/${b.govde.id}`)).govde.asama, 'onay');
    const onay = await a(`/v1/etiket/${b.govde.id}/asama`, { json: { kisi: 'K-EYILDIRIM', eylem: 'onayla' } });
    assert.equal(onay.durum, 403);
    assert.equal(onay.govde.kod, 'sef_pin');
    assert.equal((await a(`/v1/etiket/${b.govde.id}/asama`, { json: { kisi: 'K-EYILDIRIM', eylem: 'reddet', neden: 'hâlâ kırık' } })).durum, 403);
    // Şef kendi PIN'iyle doğrular: aynı işler geçer
    assert.equal((await a('/v1/sef-pin', { json: { kisi: 'K-EYILDIRIM', pin: '246801' } })).durum, 200);
    assert.equal((await a(`/v1/etiket/${b.govde.id}/asama`, { json: { kisi: 'K-EYILDIRIM', eylem: 'onayla' } })).durum, 200);
    assert.equal((await a('/v1/tanimlar/kontrol', { json: { kisi: 'K-EYILDIRIM', tip: 'forklift', liste } })).durum, 200);
    // K-EYILDIRIM'un doğrulamasıyla başka mühendislik yöneticisi (K-DKARACA) adına yazılamaz
    const c = await a('/v1/etiket', { json: { yineDeAc: true, ekipman: 'FL-03', renk: 'kirmizi', aciklama: 'fren', kisi: 'K-O01' } });
    const baska = await a(`/v1/etiket/${c.govde.id}/ata`, { json: { kisi: 'K-DKARACA', sorumlu: 'K-MKAYA' } });
    assert.equal(baska.durum, 403);
    assert.equal(baska.govde.kod, 'sef_pin');
    assert.equal((await a(`/v1/etiket/${c.govde.id}/ata`, { json: { kisi: 'K-EYILDIRIM', sorumlu: 'K-MKAYA' } })).durum, 200);
    // Şef doğrulaması kapatılınca yine istenir
    await a('/v1/sef-pin', { json: { cikis: true } });
    assert.equal((await a(`/v1/etiket/${c.govde.id}/ata`, { json: { kisi: 'K-EYILDIRIM', sorumlu: 'K-SAYDIN' } })).durum, 403);
  } finally { await kapat(); }
});

test('demo ve GIRIS=kisi: şef PIN adımı istenmez (kimlik oturumdan ya da demo vitrini)', async () => {
  const d = await kur();
  try {
    const a = d.tarayici();
    await a('/v1/baslangic');
    const e = await a('/v1/etiket', { json: { yineDeAc: true, ekipman: 'FL-01', renk: 'kirmizi', aciklama: 'hortum', kisi: 'K-O01' } });
    assert.equal((await a(`/v1/etiket/${e.govde.id}/ata`, { json: { kisi: 'K-EYILDIRIM', sorumlu: 'K-MKAYA' } })).durum, 200);
  } finally { await d.kapat(); }
  const k = await kur({ MOD: 'kurum', GIRIS: 'kisi' });
  try {
    pinTanimla(k.store, 'K-EYILDIRIM', '246801');
    const a = k.tarayici();
    assert.equal((await a('/v1/giris', { json: { kisi: 'K-EYILDIRIM', pin: '246801' } })).durum, 200);
    const e = await a('/v1/etiket', { json: { yineDeAc: true, ekipman: 'FL-01', renk: 'kirmizi', aciklama: 'hortum' } });
    assert.equal((await a(`/v1/etiket/${e.govde.id}/ata`, { json: { sorumlu: 'K-MKAYA' } })).durum, 200);
  } finally { await k.kapat(); }
});

test('kurum kipinde varsayılan giriş kişi kodu + PIN; ortak şifre açıkça GIRIS=site ister', () => {
  const k = loadConfig({ MOD: 'kurum' });
  assert.deepEqual(k.errors, []);
  assert.equal(k.girisModu, 'kisi');
  // Eski kurulum: SITE_SIFRESI var, GIRIS yazılmamış. Sessizce kişi girişine geçip herkesi dışarıda bırakmasın: sunucu söyler.
  assert.ok(loadConfig({ MOD: 'kurum', SITE_SIFRESI: SIFRE }).errors.some((e) => /GIRIS=site/.test(e)));
  assert.equal(loadConfig({ MOD: 'kurum', GIRIS: 'site', SITE_SIFRESI: SIFRE }).girisModu, 'site');
  assert.equal(loadConfig({ MOD: 'demo' }).girisModu, 'site', 'demo değişmez');
});

// --- 3. Nabız Analiz: döngü dışı arızalar --------------------------------------------------------------------------
test('Bakım ekranı Nabız Analiz\'in donguDisi alanını yazar: "47 arıza (2\'si ilk bakımdan önce, hesaba girmedi)"', () => {
  const js = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  // Ekrandaki iki işlevi sayfadan alıp çalıştır (tarayıcı sınaması: tests/ekran ve DURUM'daki 390/1280 px denetimi)
  const al = (ad) => js.slice(js.indexOf(`function ${ad}(`), js.indexOf('\n}\n', js.indexOf(`function ${ad}(`)) + 2);
  const window = { DIL: 'tr' };
  const __ = (m, a = []) => m.replace(/\{(\d)\}/g, (_, i) => a[i]);
  const { iyelikEki, arizaSayisiMetni } = new Function('window', '__', `${al('iyelikEki')}\n${al('arizaSayisiMetni')}\nreturn { iyelikEki, arizaSayisiMetni };`)(window, __);
  assert.equal(arizaSayisiMetni({ n: 47, donguDisi: 2 }), "47 arıza (2'si ilk bakımdan önce, hesaba girmedi)");
  assert.equal(arizaSayisiMetni({ n: 47, donguDisi: 0 }), '47 arıza');
  assert.equal(arizaSayisiMetni({ n: 47 }), '47 arıza', 'eski Nabız Analiz (alan yok) bozulmaz');
  const ekler = { 1: "1'i", 2: "2'si", 3: "3'ü", 4: "4'ü", 5: "5'i", 6: "6'sı", 7: "7'si", 8: "8'i", 9: "9'u", 10: "10'u", 20: "20'si", 30: "30'u", 40: "40'ı", 50: "50'si", 60: "60'ı", 70: "70'i", 80: "80'i", 90: "90'ı", 100: "100'ü", 1000: "1000'i", 12: "12'si", 46: "46'sı" };
  for (const [n, beklenen] of Object.entries(ekler)) assert.equal(iyelikEki(Number(n)), beklenen);
  window.DIL = 'en';
  assert.equal(iyelikEki(2), '2');
  const en = readFileSync(new URL('../web/i18n-en.js', import.meta.url), 'utf8');
  assert.match(en, /"\{0\} arıza \(\{1\} ilk bakımdan önce, hesaba girmedi\)": ".*before the first maintenance, not counted\)"/);
});
