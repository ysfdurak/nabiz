// 27 Aralık 2026 zor veri turu (ortak kural K2: sessiz üst sınır yok). Her test düzeltmeden önceki kodda kırmızıydı.
//   05: yönetici özeti dönem etiketini ve kapanma süresini 20.000'de kesilmiş listeden hesaplıyordu (NB-09'un geri gelişi:
//       24 Aralık düzeltmesi sınırı kaldırmamış, 2.000'den 20.000'e çekmişti)
//   D1: etiketler.csv 20.000 satırda sessizce kesiliyordu · D3: açık etiket, duruş ve kontrol sayımları da sınırlı listeden
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openStore, ETIKET_AZAMI } from '../server/store.js';
import { servisOlustur } from '../server/servis.js';
import { createServer } from 'node:http';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { tabloOku } from '../web/ice-aktarma.js';
import { anMs } from '../src/cekirdek/zaman.js';

const GOMULU = JSON.parse(readFileSync(join(resolve(import.meta.dirname, '..'), 'veri', 'ana-veriler.json'), 'utf8'));
const OP = GOMULU.kisiler.find((k) => k.rol === 'operator').kod;
const SIMDI = anMs('2026-12-24', 10), BAS = anMs('2026-12-01', 6);
const createServis = (store) => servisOlustur({ store, ana: () => GOMULU, ariza: { acik: false }, simdi: () => SIMDI });
const N = ETIKET_AZAMI + 1;   // eski sınır + 1

/** n etiketli kurum alanı. En ESKİ etiket tek beyazdır ve 10 saatte kapanmıştır: kesilen liste tam onu düşürür. */
function kur(n, durum) {
  const store = openStore(join(mkdtempSync(join(tmpdir(), 'nabiz-zv27-')), 't.db'));
  const servis = servisOlustur({ store, ana: () => GOMULU, ariza: { acik: false }, simdi: () => SIMDI });
  store.ornekYukle('ana', { kontroller: [], etiketler: Array.from({ length: n }, (_, i) => {
    const olusturma = BAS + i * 60_000;
    return { id: `E-${String(i).padStart(12, '0')}`, ekipman: 'FL-01', renk: i ? 'kirmizi' : 'beyaz', aciklama: `Sorun ${i}`, kisi: OP, olusturma, durus: 0,
      ...(durum === 'kapali' ? { durum, kapatan: OP, kapanis: olusturma + (i ? 2 : 10) * 3600e3 } : { durum: 'acik', hedef: '2026-12-20' }) };
  }) });
  return { store, servis };
}

test('05: özet, dönemde 20.001 etiket varken sayıyı ve kapanma süresini bütün kayıttan verir', () => {
  const { servis } = kur(N, 'kapali');
  const o = servis.ozet('ana', { gun: 30 });
  assert.deepEqual(o.donemEtiket, { kirmizi: N - 1, beyaz: 1 });
  assert.deepEqual(o.ortKapanmaSaat, { kirmizi: 2, beyaz: 10 });
});

test('D1: etiketler.csv 20.001 etiketin hepsini yazar', () => {
  const { servis } = kur(N, 'kapali');
  const d = servis.disaEtiketler('ana', { durum: 'kapali' });
  assert.equal(d.satirlar.length, N);
  assert.equal(new Set(d.satirlar.map((s) => s[0])).size, N);
});

test('D3: 20.001 açık etikette özetin açık ve geciken sayıları, sabah özeti ve olgunluk tamdır', async () => {
  const { servis } = kur(N, 'acik');
  const o = servis.ozet('ana', { gun: 30 });
  assert.equal(o.acik.kirmizi + o.acik.beyaz, N);
  assert.equal(o.acik.geciken, N);
  assert.match((await servis.sabahOzeti('ana')).metin, new RegExp(String(N).replace(/(\d)(?=(\d{3})+$)/g, '$1\\.?')));
  assert.ok(servis.olgunluk('ana').tipler);
});

test('D3: dönem hesabı için okunan duruş ve kontrol sınırsızdır (1.001 duruş, 100.001 kontrol)', () => {
  const { store } = kur(0, 'acik');
  for (let i = 0; i < 1001; i++) store.durusEkle('ana', { ekipman: 'FL-01', tur: 'mekanik', kayip: 'ariza', kisi: OP, baslangic: BAS + i * 60_000, bitis: BAS + i * 60_000 + 30_000, olusturma: BAS });
  assert.equal(store.duruslar('ana', { bas: 0, limit: null }).length, 1001);
  assert.equal(store.duruslar('ana', { bas: 0 }).length, 200, 'ekran listesi varsayılanı değişmedi');
  store.ornekYukle('ana', { etiketler: [], kontroller: Array.from({ length: 100_001 }, (_, i) => ({ ekipman: 'FL-01', kisi: OP, vardiya: 1, gun: '2026-12-01', baslangic: BAS + i * 1000, bitis: BAS + i * 1000 + 500, sonuc: [] })) });
  assert.equal(store.kontroller('ana', { bas: 0 }).length, 100_001);
});

// ---- İkinci tur (27 Aralık 2026): sınırsız dışa aktarma bütün listeyi belleğe alıyordu; 320 MB'lık kapta 100.000 etikette süreç düşüyordu.
test('etiketler.csv akışla yazılır: sayfa sayfa üretilir, satır sayısı ve sırası ekrandaki listeyle aynıdır (dört süzgeç, TR ve EN)', async () => {
  const N2 = 2345, dizin = mkdtempSync(join(tmpdir(), 'nabiz-akis-'));
  const config = loadConfig({ MOD: 'demo', DATA_DIR: dizin, APP_URL: 'https://nabiz.ornek.test/' });
  const store = openStore(join(dizin, 'n.db'));
  const app = createApp({ config, store, ana: () => GOMULU, ariza: { acik: false }, simdi: () => SIMDI });
  app.ornekKaynagi(() => ({ kontroller: [], etiketler: Array.from({ length: N2 }, (_, i) => ({ id: `E-${String(i).padStart(12, '0')}`, ekipman: 'FL-01', renk: i % 3 ? 'kirmizi' : 'beyaz',
    aciklama: [`Sorun ${i}`, '=2+2', 'a;b, "c"', 'iki\nsatır'][i % 4], kisi: OP, olusturma: BAS + (i % 700) * 60_000, durus: 0, ...(i % 2 ? { durum: 'kapali', kapatan: OP, kapanis: BAS + (i % 900 + 700) * 60_000 } : { durum: 'acik', hedef: i % 5 ? '2026-12-20' : '2026-12-30' }) })) }));
  const server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const adres = `http://127.0.0.1:${server.address().port}`;
    const cookie = (await fetch(`${adres}/v1/baslangic`)).headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const kum = /nabiz_alan=([^;]+)/.exec(cookie)[1];
    // Beklenen: üretilen veriden bağımsız sayım (i tek ise kapalı; açıkların 5'e bölünmeyeni gecikmiş)
    const tek = Math.floor(N2 / 2), geciken = Array.from({ length: N2 }, (_, i) => i).filter((i) => i % 2 === 0 && i % 5).length;
    for (const [sorgu, beklenen] of [['', N2], ['?durum=kapali', tek], ['?durum=acik', N2 - tek], ['?geciken=1', geciken]]) for (const dil of ['tr', 'en']) {
      const r = await fetch(`${adres}/v1/disa/etiketler.csv${sorgu}`, { headers: { cookie, 'x-dil': dil } });
      const metin = Buffer.from(await r.arrayBuffer()).toString('utf8');
      assert.equal(r.headers.get('content-length'), null, 'akışla gider');
      const t = tabloOku(metin);
      assert.deepEqual([t.satirlar.length, t.atlananlar.length, t.uyarilar.length], [beklenen, 0, 0], `${sorgu} ${dil}`);
      // Sıra ekrandaki listeyle aynı
      const durum = /durum=(\w+)/.exec(sorgu)?.[1];
      const liste = store.etiketler(kum, { durum, gecikenBugun: sorgu.includes('geciken') ? '2026-12-24' : undefined, oncelikBugun: '2026-12-24', limit: null }).map((e) => e.id);
      assert.deepEqual(t.satirlar.map((x) => x.hucreler[0]), liste);
    }
    assert.equal((await fetch(`${adres}/v1/disa/etiketler.csv?ekipman=YOK-1`, { headers: { cookie } })).status, 404, 'süzgeç hatası dosya başlamadan söylenir');
    const { parcalar } = createServis(store).disaEtiketler(kum);
    assert.ok([...parcalar()].every((p) => p.length <= 500), 'bir parça en çok 500 satır');
  } finally { await new Promise((r) => { server.closeAllConnections(); server.close(r); }); }
});

test('6-07: olgunlukta gece 00:30 kapanışı Türkiye gününe yazılır (hedefi dün olan etiket zamanında sayılmaz)', () => {
  const { store, servis } = kur(0, 'acik');
  // Hedef 20 Aralık. 4'ü 20 Aralık 23:30'da (zamanında), 6'sı 21 Aralık 00:30'da kapandı (UTC günü hâlâ 20 Aralık): 4/10 = %40
  store.ornekYukle('ana', { kontroller: Array.from({ length: 12 }, (_, i) => ({ ekipman: 'FL-01', kisi: OP, vardiya: 1, gun: '2026-12-10', baslangic: anMs('2026-12-10', 8) + i * 60_000, bitis: anMs('2026-12-10', 8) + i * 60_000 + 50_000, sonuc: [] })),
    etiketler: Array.from({ length: 10 }, (_, i) => ({ id: `E-${String(i).padStart(12, '0')}`, ekipman: 'FL-01', renk: 'beyaz', aciklama: 'Kir', kisi: OP, olusturma: anMs('2026-12-18', 9), durus: 0, hedef: '2026-12-20', durum: 'kapali', kapatan: OP, kapanis: i < 4 ? anMs('2026-12-20', 23, 30) : anMs('2026-12-21', 0, 30) })) });
  assert.match(servis.olgunluk('ana').tipler.find((t) => t.tip === 'forklift').adimlar[1].kanit, /Hedefinde kapanan beyaz etiket: %40 /);
});

test('6-01: hızlı istemcide de her parçadan sonra sıra başka isteklere verilir', () => {
  const kaynak = readFileSync(new URL('../server/app.js', import.meta.url), 'utf8');
  assert.match(kaynak, /if \(!res\.write\(yaz\(satirlar\)\)\) await bosalsin\(\); await siraVer\(\);/);
});

test('kontroller veritabanında sayılır: uyum satırı, hızlı kontrol ve kişi sırası elle sayılanla aynı; sorunlu maddeler en yeniden eskiye', () => {
  const store = openStore(join(mkdtempSync(join(tmpdir(), 'nabiz-grup-')), 'n.db'));
  const G = Date.parse('2026-12-21T08:05:00+03:00'), SN = 1000;
  const ekle = (ekipman, kisi, dk, sn, nok = []) => store.kontrolEkle('ana', { ekipman, kisi, gun: '2026-12-21', vardiya: 1, baslangic: G + dk * 60 * SN, bitis: G + dk * 60 * SN + sn * SN,
    sonuc: ['a', 'b', 'c'].map((madde) => ({ madde, durum: nok.includes(madde) ? 'nok' : 'ok' })) });
  // En az süre: FL-01 18 sn, KV-01 30 sn, listede olmayan ekipman 24 sn. Tam sınırdaki kontrol hızlı değildir.
  ekle('FL-01', 'K-1', 0, 17, ['a']); ekle('FL-01', 'K-1', 5, 18); ekle('KV-01', 'K-2', 10, 29, ['b']); ekle('KV-01', 'K-2', 15, 30, ['b', 'c']); ekle('ESKI-1', 'K-3', 20, 23); ekle('ESKI-1', 'K-3', 25, 24);
  const enAz = { 'FL-01': 18 * SN, 'KV-01': 30 * SN };
  assert.deepEqual(store.kontrolDonemOzeti('ana', G, enAz, 24 * SN).map((x) => [x.ekipman, x.gun, x.vardiya, x.adet, x.hizli]), [['ESKI-1', '2026-12-21', 1, 2, 1], ['FL-01', '2026-12-21', 1, 2, 1], ['KV-01', '2026-12-21', 1, 2, 1]]);
  assert.deepEqual(store.hizliKontrolKisileri('ana', G, enAz, 24 * SN).map((x) => [x.kisi, x.adet]), [['K-3', 1], ['K-2', 1], ['K-1', 1]], 'eşitlikte son hızlı kontrolü yeni olan önce');
  assert.deepEqual([...store.sorunluMaddeler('ana', G)], [['KV-01|b', 2], ['KV-01|c', 1], ['FL-01|a', 1]]);
  store.close();
});
