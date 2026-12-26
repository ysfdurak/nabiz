// Sorgu bütçesi: yük senaryosunun (tests/yuk/senaryo.py) çağırdığı uçların SQL sayısı veriden bağımsızdır ve
// tests/sorgu-butcesi.json'daki bütçeyi aşmaz. Şablon: ysfdurak.com/sablonlar/sorgu-butcesi (kopya: sorgu-butcesi.mjs).
//
// Neden (25 Aralık 2026): Zimmet'te satır başına sorgu PR testlerinden geçip gece 1000 kullanıcıda p95'i 11 → 433 ms yaptı.
// Gece testi gürültülüdür ve birleştikten sonra koşar; sorgu sayısı gürültüsüzdür. Her uç HTTP üzerinden iki deneme alanında
// çağrılır: örnek geçmiş ve 5 katı (kontrol, etiket; ayrıca 200 duruş ve iki katı ekipman). Sayı büyürse ya da bütçeyi aşarsa kırmızı; ileti en çok
// yinelenen sorguyu söyler. Bütçeyi güncellemek: SORGU_BUTCESI_YAZ=1 node --test tests/sorgu-butcesi.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, kok } from '../server/config.js';
import { openStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { anaVeriKaynagi } from '../server/ana-veri.js';
import { ornekGecmis } from '../src/cekirdek/ornek.js';
import { anMs } from '../src/cekirdek/zaman.js';
import { sorguSayaci, nodeSqliteSay, butceDenetle, butceOku } from './sorgu-butcesi.mjs';

const SIMDI = anMs('2026-11-24', 10, 30);
// Arıza Defteri ve Nabız Analiz dosyadan taklit edilir (tests/v2.test.js ile aynı veri); sayılan yalnız Nabız'ın kendi sorgularıdır.
const oku = (ad) => JSON.parse(readFileSync(new URL(`./veri/${ad}`, import.meta.url)));
const ARIZA = {
  acik: true, yazabilir: false,
  arizalar: async () => ({ kayitlar: [] }), arizalarDonem: async () => ({ kayitlar: [] }), uretim: async () => oku('uretim-14.json'), ozet: async () => oku('ozet-30.json'),
  turKayitlari: async () => oku('arizalar-RT-HID-180.json'), bulgular: async () => oku('bulgular-180.json'),
};
const ANALIZ = { acik: true, guvenilirlik: async () => oku('guvenilirlik.json') };
const KAT = 5;

/** Örnek geçmiş; buyuk: kontrol ve etiketler KAT katı (etiketin kontrol sırası kopyada da kendi kontrolünü gösterir). */
function ornek(ana, buyuk) {
  const o = ornekGecmis(ana, SIMDI);
  if (!buyuk) return o;
  const n = o.kontroller.length;
  return {
    kontroller: Array.from({ length: KAT }, () => o.kontroller).flat(),
    etiketler: Array.from({ length: KAT }, (_, k) => o.etiketler.map((e) => ({ ...e, kontrolSira: e.kontrolSira == null ? e.kontrolSira : e.kontrolSira + k * n }))).flat(),
  };
}

async function kur(buyuk, acik) {
  const config = loadConfig({ MOD: 'demo', DATA_DIR: mkdtempSync(join(tmpdir(), 'nabiz-sorgu-')), APP_URL: 'https://nabiz.ornek.test/', DAKIKALIK_ISTEK: '1000' });
  assert.deepEqual(config.errors, []);
  const store = openStore(join(config.dataDir, 'n.db'));
  const ana = anaVeriKaynagi({ store, ariza: { acik: false }, kok });
  // Büyükte ekipman da iki katı (FL-51, RT-53…): liste, özet ve kart ekipman başına sorgu atmamalı
  let anaV = ana.al();
  if (buyuk) {
    anaV = structuredClone(anaV);
    anaV.ekipmanlar.push(...anaV.ekipmanlar.map((e) => ({ ...e, kod: e.kod.replace(/-(\d+)$/, (_, n) => `-${Number(n) + 50}`), ad: `${e.ad} (2)` })));
  }
  const app = createApp({ config, store, ana: () => anaV, ariza: ARIZA, analiz: ANALIZ, simdi: () => SIMDI });
  app.ornekKaynagi(() => ornek(anaV, buyuk));
  const server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  acik.push(server);
  const adres = `http://127.0.0.1:${server.address().port}`;
  const cerez = new Map();
  const iste = async (yol, json, kisi) => {
    const headers = { ...(cerez.size ? { cookie: [...cerez].map(([k, v]) => `${k}=${v}`).join('; ') } : {}), ...(json ? { 'content-type': 'application/json' } : {}), ...(kisi ? { 'x-nabiz-kisi': kisi } : {}) };
    const r = await fetch(adres + yol, { method: json ? 'POST' : 'GET', headers, body: json ? JSON.stringify(json) : undefined });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const [k, v] = kv.split('='); if (v) cerez.set(k, v); }
    const govde = (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text();
    // Bozuk istek sıfır sorguyla "geçmesin": her uç başarılı yanıt almalı
    assert.ok(r.status < 300, `${yol}: ${r.status} ${JSON.stringify(govde).slice(0, 200)}`);
    return govde;
  };
  await iste('/v1/baslangic');
  const kum = cerez.get('nabiz_alan');
  if (buyuk) {
    // Duruş geçmişi (örnekte yok): her gün iki duruş, 100 gün
    for (let i = 0; i < 200; i++) store.durusEkle(kum, { ekipman: i % 2 ? 'KV-02' : 'FL-01', tur: i % 2 ? 'KV-HIZ' : 'FL-HID', kayip: i % 2 ? 'hiz' : 'ariza', kisi: 'K-O01', baslangic: SIMDI - (i + 1) * 12 * 3_600_000, bitis: SIMDI - (i + 1) * 12 * 3_600_000 + 1_800_000, aciklama: 'Hat yavaşladı', olusturma: SIMDI - i * 1000 });
  }
  const liste = (await iste('/v1/ekipman/RT-03')).kontrolListesi;
  const etiket = (await iste('/v1/etiket?durum=acik&renk=kirmizi')).etiketler?.[0]?.id;
  assert.ok(etiket, 'açık kırmızı etiket yok');
  return { iste, liste, etiket };
}

const UCLAR = {
  // Operatör: vardiya kontrolü, ekipman kartı, etiket, duruş
  'GET /v1/baslangic': (o) => o.iste('/v1/baslangic'),
  'GET /v1/ekipman': (o) => o.iste('/v1/ekipman'),
  'GET /v1/ekipman/:kod': (o) => o.iste('/v1/ekipman/FL-01'),
  'POST /v1/kontrol': (o) => o.iste('/v1/kontrol', { ekipman: 'RT-03', kisi: 'K-O01', sonuc: o.liste.map((m) => ({ madde: m.kod, durum: 'ok' })) }),
  'POST /v1/etiket': (o) => o.iste('/v1/etiket', { ekipman: 'FL-01', renk: 'kirmizi', durus: true, tur: 'FL-LAS', aciklama: 'Sağ ön tekerde aşınma, titreşim var', kisi: 'K-O01' }),
  'POST /v1/durus': (o) => o.iste('/v1/durus', { ekipman: 'KV-02', tur: 'KV-HIZ', kisi: 'K-O01', sureDk: 20, aciklama: 'Hat yavaşladı' }),
  // Teknisyen: açık kırmızı etiketler, etiket ayrıntısı
  'GET /v1/etiket': (o) => o.iste('/v1/etiket?durum=acik&renk=kirmizi'),
  'GET /v1/etiket/:id': (o) => o.iste(`/v1/etiket/${o.etiket}`),
  // Mühendislik yöneticisi: kayıp, özet, OEE, olgunluk
  'GET /v1/kayip': (o) => o.iste('/v1/kayip'),
  'GET /v1/ozet': (o) => o.iste('/v1/ozet', null, 'K-EYILDIRIM'),
  'GET /v1/oee/:kod': (o) => o.iste('/v1/oee/FL-01'),
  'GET /v1/olgunluk': (o) => o.iste('/v1/olgunluk'),
  'GET /v1/bakim': (o) => o.iste('/v1/bakim'),
};

test('yük senaryosunun uçları: sorgu sayısı veriyle büyümez ve bütçede kalır', async (t) => {
  const sayac = sorguSayaci();
  await nodeSqliteSay(sayac);
  t.after(() => sayac.kaldir());
  const acik = [];
  t.after(() => Promise.all(acik.map((s) => new Promise((r) => s.close(r)))));
  const { olcum, hatalar } = await butceDenetle({ sayac, uclar: UCLAR, butce: butceOku(new URL('./sorgu-butcesi.json', import.meta.url)), kur: (buyuk) => kur(buyuk, acik) });
  assert.ok(olcum.length >= 12);
  assert.deepEqual(hatalar, []);
});
