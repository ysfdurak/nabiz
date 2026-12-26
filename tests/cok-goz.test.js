// Çok gözlü tarama (17 Aralık 2026): iki incelemecinin ekranda bulduğu, parçaların arasındaki hatalar. Her test bir bulguyu korur.
// Ekranda görünen kısımları tests/ekran/ekran.json denetler.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as oee from '../src/cekirdek/oee.js';
import { a3Taslagi } from '../src/cekirdek/a3.js';
import { kontrolUyumu } from '../src/cekirdek/kurallar.js';
import { ornekGecmis } from '../src/cekirdek/ornek.js';
import { sabahOzeti } from '../src/cekirdek/sabah-ozeti.js';
import { anMs, gunEkle, istanbulGunu } from '../src/cekirdek/zaman.js';
import { dilde } from '../server/i18n-sunucu.mjs';
import { loadConfig, kok } from '../server/config.js';
import { openStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { anaVeriKaynagi } from '../server/ana-veri.js';
import ana from '../veri/ana-veriler.json' with { type: 'json' };

const oku = (ad) => JSON.parse(readFileSync(new URL(`./veri/${ad}`, import.meta.url)));
const URETIM = oku('uretim-14.json'), OZET = oku('ozet-30.json'), RTHID = oku('arizalar-RT-HID-180.json'), BULGU = oku('bulgular-180.json'), GUV = oku('guvenilirlik.json');
const SIMDI = Date.parse(readFileSync(new URL('./veri/zaman.txt', import.meta.url), 'utf8').trim());

async function kur({ ornek = false, env = {}, yazabilir = false } = {}) {
  const config = loadConfig({ MOD: 'demo', DATA_DIR: mkdtempSync(join(tmpdir(), 'nabiz-cg-')), APP_URL: 'https://nabiz.ornek.test/', DAKIKALIK_ISTEK: '1000', ...env });
  assert.deepEqual(config.errors, []);
  const store = openStore(join(config.dataDir, 'n.db'));
  const ariza = { acik: true, yazabilir, arizalar: async () => ({ kayitlar: [] }), uretim: async () => URETIM, ozet: async () => OZET, turKayitlari: async () => RTHID, bulgular: async () => BULGU };
  const saat = { an: SIMDI };
  const app = createApp({ config, store, ana: anaVeriKaynagi({ store, ariza: { acik: false }, kok }).al, ariza, analiz: { acik: true, guvenilirlik: async () => GUV }, simdi: () => saat.an });
  if (ornek) app.ornekKaynagi(() => ornekGecmis(ana, SIMDI));
  const server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  let cerez = '';
  const iste = async (yol, govde, headers = {}) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}${yol}`, { method: govde ? 'POST' : 'GET', headers: { ...headers, ...(cerez ? { cookie: cerez } : {}), ...(govde ? { 'content-type': 'application/json' } : {}) }, body: govde ? JSON.stringify(govde) : undefined });
    const c = r.headers.getSetCookie()[0];
    if (c) cerez = c.split(';')[0];
    const json = (r.headers.get('content-type') || '').includes('json');
    return { durum: r.status, basliklar: r.headers, govde: json ? await r.json() : await r.text() };
  };
  await iste('/v1/baslangic');
  const kontrol = async (ekipman, kisi, nok = []) => {
    saat.an += 1000; // ardışık kontroller aynı ana düşmesin
    const liste = (await iste(`/v1/ekipman/${ekipman}`)).govde.kontrolListesi;
    const r = await iste('/v1/kontrol', { ekipman, kisi, sonuc: liste.map((m) => ({ madde: m.kod, durum: nok.includes(m.kod) ? 'nok' : 'ok' })) });
    assert.equal(r.durum, 201);
    return r.govde;
  };
  const satir = async (kod) => (await iste('/v1/ekipman')).govde.ekipmanlar.find((e) => e.kod === kod);
  return { iste, kontrol, satir, store, saat, servis: app.servis, kapat: () => new Promise((r) => server.close(r)) };
}
const dene = (ad, secenek, fn) => test(ad, async () => { const k = await kur(secenek); try { await fn(k); } finally { await k.kapat(); } });

dene('deneme alanında kaydedilen duruş Kayıp, OEE ve Pareto\'ya yansır', {}, async ({ iste }) => {
  const once = (await iste('/v1/kayip?gun=30')).govde;
  assert.equal((await iste('/v1/durus', { ekipman: 'FL-02', tur: 'FL-FRN', kisi: 'K-O01', sureDk: 600 })).durum, 201);
  const sonra = (await iste('/v1/kayip?gun=30')).govde;
  const e = (v) => v.oee.ekipman.find((x) => x.kod === 'FL-02');
  assert.ok(e(sonra).durusDk > e(once).durusDk, `FL-02 duruşu artmalı: ${e(once).durusDk} → ${e(sonra).durusDk}`);
  assert.ok(e(sonra).kullanilabilirlik < e(once).kullanilabilirlik);
  const top = (v) => v.kayiplar.reduce((t, k) => t + k.durusDk, 0);
  assert.equal(top(sonra) - top(once), 600);
  assert.ok(sonra.pareto.some((p) => p.kod === 'FL-FRN'));
  // Kart ile liste farkı gizlenmez: OEE'ye girmeyen kısım ayrıca döner
  const durus = sonra.kayiplar.filter((k) => oee.DURUS_KAYIPLARI.has(k.kod)).reduce((t, k) => t + k.sureDk, 0);
  assert.equal(durus, sonra.oee.depo.durusDk + sonra.oeeDisiDurusDk);
});

test('gönderilen alanda (kurum) elle duruş ikinci kez eklenmez: kayıt Arıza Defteri\'nden gelir', async () => {
  const k = await kur({ yazabilir: true });
  try {
    const once = await k.servis.kayipAnalizi('ana', { gun: 30 });
    k.servis.durusKaydet('ana', { ekipman: 'FL-02', tur: 'FL-FRN', kisi: 'K-O01', sureDk: 100 });
    assert.deepEqual((await k.servis.kayipAnalizi('ana', { gun: 30 })).kayiplar, once.kayiplar);
  } finally { await k.kapat(); }
});

test('duruş ekleme: vardiyalara bölünür, planlı süreyi aşmaz; süren vardiyada yalnız duruş kadar süre eklenir; girdi değişmez', () => {
  const gun = '2026-11-24';
  const satirlar = [{ gun, vardiya: 3, ekipman: 'FL-01', tip: 'forklift', planli_dk: 400, durus_dk: 0, uretilen: 100, hatali: 0 }];
  const y = oee.durusEkle(satirlar, [{ ekipman: 'FL-01', kayip: 'ariza', baslangic: anMs(gun, 0), bitis: anMs(gun, 9) }, { ekipman: 'FL-01', kayip: 'kalite', baslangic: anMs(gun, 8), bitis: anMs(gun, 9) }],
    { ekipmanlar: ana.ekipmanlar, tipler: ana.tipler, simdi: anMs(gun, 10) });
  assert.deepEqual(y.map((s) => [s.vardiya, s.planli_dk, s.durus_dk]), [[3, 400, 400], [1, 60, 60]]);
  assert.equal(satirlar[0].durus_dk, 0);
});

dene('6 büyük kayıp, OEE ile aynı şeyi söyler: hız kaybı 0 değil, duruş kayıpları kartla tutar', {}, async ({ iste }) => {
  const v = (await iste('/v1/kayip?gun=30')).govde;
  const k = Object.fromEntries(v.kayiplar.map((x) => [x.kod, x.sureDk]));
  assert.equal(k.hiz, v.oee.depo.kayipDk.hiz);
  assert.equal(k.kalite, v.oee.depo.kayipDk.kalite);
  assert.equal(v.kayiplar[0].kod, 'hiz', 'en büyük kayıp listede de en üstte');
});

test('tipler toplanınca da OEE = kullanılabilirlik × performans × kalite', () => {
  const tipler = { a: { idealHiz: 24 }, b: { idealHiz: 2400 } };
  const o = oee.oeeTopla([{ tip: 'a', planli_dk: 1000, durus_dk: 0, uretilen: 300, hatali: 60 }, { tip: 'b', planli_dk: 1000, durus_dk: 0, uretilen: 30000, hatali: 0 }], tipler);
  assert.ok(Math.abs(o.oee - o.kullanilabilirlik * o.performans * o.kalite) < 0.0015, `${o.oee} ≠ ${o.kullanilabilirlik * o.performans * o.kalite}`);
});

dene('30 günlük uyum: kontrol kaydı 7 günlükse payda 7 gün; 30 ve 7 gün aynı oranı verir', { ornek: true }, async ({ iste }) => {
  const o7 = (await iste('/v1/ozet?gun=7')).govde, o30 = (await iste('/v1/ozet?gun=30')).govde;
  assert.deepEqual(o30.uyum, o7.uyum);
  assert.equal(o30.uyumGun, 7);
  assert.deepEqual(o30.ekipmanUyum, o7.ekipmanUyum);
});

test('uyum oranı iki kez yuvarlanmaz: 19/21 = %90', () => {
  const kontroller = Array.from({ length: 19 }, (_, i) => ({ ekipman: 'FL-01', gun: gunEkle('2026-11-24', -Math.floor(i / 3)), vardiya: (i % 3) + 1 }));
  const u = kontrolUyumu(kontroller, [{ kod: 'FL-01', tip: 'forklift' }], ana.tipler, { bugun: '2026-11-24', simdi: anMs('2026-11-24', 23), gunSayisi: 7 });
  assert.deepEqual([u.yapilan, u.beklenen, Math.round(u.oran * 100)], [19, 21, 90]);
});

dene('duran ekipman sayısı etiket değil ekipman sayar; süren duruş kaydı da sayılır', {}, async ({ iste, satir }) => {
  const ac = (madde) => iste('/v1/etiket', { ekipman: 'RT-01', renk: 'kirmizi', madde, aciklama: madde, kisi: 'K-O01', durus: true });
  assert.equal((await ac('aku')).durum, 201);
  assert.equal((await ac('hidrolik')).durum, 201);
  assert.equal((await iste('/v1/ozet')).govde.acik.durus, 1);
  await iste('/v1/durus', { ekipman: 'FL-03', tur: 'FL-HID', kisi: 'K-O01', devam: true });
  assert.equal((await iste('/v1/ozet')).govde.acik.durus, 2);
  assert.deepEqual((await satir('FL-03')).duruyor, ['durus']);
});

dene('emniyet sorunu: etiketi açılmadan çıkılırsa ekipman duruyor sayılır; operatörün ikinci kontrolü silmez', {}, async ({ iste, kontrol, satir }) => {
  const ilk = await kontrol('ST-02', 'K-O01', ['bariyer']);
  assert.deepEqual((await satir('ST-02')).duruyor, ['emniyet']);
  const o = (await iste('/v1/ozet')).govde;
  assert.deepEqual([o.acik.durus, o.etiketsiz[0].ekipman, o.etiketsiz[0].emniyet], [1, 'ST-02', true]);
  const ikinci = await kontrol('ST-02', 'K-O02');
  assert.deepEqual(ikinci.duruyor, ['emniyet'], 'ikinci kontrol "vardiyaya hazır" diyemez');
  assert.equal(ikinci.etiketsiz[0].kontrol, ilk.kontrol.id);
  // Etiket açılınca sorun etikete geçer; etiket kapanınca ekipman serbest
  const e = await iste('/v1/etiket', { ekipman: 'ST-02', renk: 'kirmizi', madde: 'bariyer', aciklama: 'fotosel', kisi: 'K-O01', kontrol: ilk.kontrol.id });
  assert.deepEqual((await satir('ST-02')).duruyor, ['etiket']);
  await iste(`/v1/etiket/${e.govde.id}/kapat`, { kisi: 'K-MKAYA', not: 'Fotosel değişti' });
  assert.equal((await satir('ST-02')).duruyor, null);
});

dene('emniyet sorununu etiketsiz yalnız teknisyen ya da mühendislik yöneticisinin kontrolü kaldırır; emniyet olmayan sorunu sonraki "Tamam" kaldırır', {}, async ({ kontrol, satir }) => {
  await kontrol('ST-02', 'K-O01', ['bariyer', 'film']);
  assert.equal((await satir('ST-02')).etiketsiz.length, 2);
  await kontrol('ST-02', 'K-O02');
  assert.deepEqual((await satir('ST-02')).etiketsiz.map((x) => x.madde), ['bariyer']);
  await kontrol('ST-02', 'K-MKAYA');
  assert.deepEqual((await satir('ST-02')).etiketsiz, []);
});

dene('kontrol sonucu açık etiketi bilir: duran ekipman vardiyaya hazır değildir', {}, async ({ iste, kontrol }) => {
  assert.equal((await kontrol('RT-02', 'K-O01')).duruyor, null);
  await iste('/v1/etiket', { ekipman: 'RT-02', renk: 'kirmizi', madde: 'direk', aciklama: 'zincir gevşek', kisi: 'K-O01', durus: true });
  const s = await kontrol('RT-02', 'K-O01');
  assert.deepEqual([s.duruyor, s.acikEtiketler.length], [['etiket'], 1]);
});

dene('iki sorunlu kontrolde ilk etiketten sonra kalan sorun etiket sayfasında hatırlatılır', {}, async ({ iste, kontrol }) => {
  const k = await kontrol('FL-01', 'K-O01', ['hidrolik', 'fren']);
  const e = await iste('/v1/etiket', { ekipman: 'FL-01', renk: 'kirmizi', madde: 'hidrolik', aciklama: 'yağ izi', kisi: 'K-O01', kontrol: k.kontrol.id });
  assert.deepEqual(e.govde.etiketsiz.map((x) => x.madde), ['fren']);
});

dene('aynı sorun için ikinci etiket önce sorulur; istenirse açılır', {}, async ({ iste }) => {
  const g = { ekipman: 'RT-01', renk: 'kirmizi', madde: 'hidrolik', aciklama: 'yağ var', kisi: 'K-O01' };
  const ilk = await iste('/v1/etiket', g);
  const ikinci = await iste('/v1/etiket', g);
  assert.deepEqual([ikinci.durum, ikinci.govde.kod, ikinci.govde.benzer?.id], [409, 'benzer', ilk.govde.id]);
  assert.equal((await iste('/v1/etiket', { ...g, yineDeAc: true })).durum, 201);
});

dene('bağlantısız etiket: aynı istemciId bir kez yazılır, açılış telefondaki andır', {}, async ({ iste }) => {
  const g = { ekipman: 'RT-01', renk: 'kirmizi', madde: 'hidrolik', aciklama: 'yağ var', kisi: 'K-O01', istemciId: 'e1b2c3d4-0001', olusturmaMs: SIMDI - 3600_000, yineDeAc: true };
  const a = await iste('/v1/etiket', g), b = await iste('/v1/etiket', g);
  assert.equal(b.govde.id, a.govde.id);
  assert.equal(Date.parse(a.govde.olusturma), Math.floor((SIMDI - 3600_000) / 1000) * 1000);
  assert.equal((await iste('/v1/etiket', { ...g, istemciId: 'x' })).durum, 400);
});

dene('süren duruş varken aynı ekipmana ikinci süren duruş açılmaz', {}, async ({ iste }) => {
  const g = { ekipman: 'FL-02', tur: 'FL-HID', kisi: 'K-O01', devam: true };
  assert.equal((await iste('/v1/durus', g)).durum, 201);
  const ikinci = await iste('/v1/durus', { ...g, tur: 'FL-LAS' });
  assert.deepEqual([ikinci.durum, ikinci.govde.kod], [409, 'suruyor']);
});

dene('duruşun başlangıç saati girilebilir; gelecekte başlayan ya da biten duruş reddedilir', {}, async ({ iste }) => {
  const yerel = (ms) => new Date(ms + 3 * 3600e3).toISOString().slice(0, 16);
  const g = { ekipman: 'FL-02', tur: 'FL-HID', kisi: 'K-O01', sureDk: 30 };
  const bas = yerel(SIMDI - 5 * 3600e3);
  const d = await iste('/v1/durus', { ...g, baslangic: bas });
  assert.deepEqual([d.govde.baslangic.slice(0, 16), d.govde.sureDk], [bas, 30]);
  for (const x of [yerel(SIMDI - 10 * 60_000), yerel(SIMDI + 3600e3), yerel(SIMDI - 8 * 86400e3), 'dün']) assert.equal((await iste('/v1/durus', { ...g, baslangic: x })).durum, 400, x);
});

dene('ertelenen hedefin izi kalır: ilk hedef, erteleyen kişi, Özet\'te ertelenen sayısı', {}, async ({ iste, saat }) => {
  const e = (await iste('/v1/etiket', { ekipman: 'ST-01', renk: 'kirmizi', madde: 'tabla', aciklama: 'gıcırtı', kisi: 'K-O01' })).govde;
  saat.an += 5 * 86400e3;
  assert.equal((await iste('/v1/ozet')).govde.acik.geciken, 1);
  const yeni = gunEkle(istanbulGunu(saat.an), 4);
  const a = (await iste(`/v1/etiket/${e.id}/ata`, { kisi: 'K-EYILDIRIM', hedefTarih: yeni })).govde;
  assert.deepEqual([a.erteleme, a.ilkHedef, a.hedefIzi.map((x) => [x.kisiAd, x.eski, x.yeni])], [1, e.hedef, [['Elif Yıldırım', e.hedef, yeni]]]);
  const o = (await iste('/v1/ozet')).govde;
  assert.deepEqual([o.acik.geciken, o.acik.ertelenen, o.ertelenenler[0].id], [0, 1, e.id]);
  await iste(`/v1/etiket/${e.id}/ata`, { kisi: 'K-EYILDIRIM', sorumlu: 'K-MKAYA' });
  assert.equal((await iste(`/v1/etiket/${e.id}`)).govde.erteleme, 1, 'yalnız sorumlu değişince iz eklenmez');
});

dene('etiket sırası: açıkta geciken önce, kapalıda son kapanan önce', { ornek: true }, async ({ iste }) => {
  const acik = (await iste('/v1/etiket?durum=acik')).govde.etiketler.map((e) => e.gecikti);
  assert.ok(acik.includes(true));
  assert.equal(acik.lastIndexOf(true) + 1, acik.filter(Boolean).length, 'gecikenler başta');
  const kapali = (await iste('/v1/etiket?durum=kapali')).govde.etiketler.map((e) => e.kapanis);
  assert.deepEqual(kapali, [...kapali].sort().reverse());
});

dene('CSV ekran dilinde iner: İngilizcede başlık, değer ve dosya adı Türkçe kalmaz', { ornek: true }, async ({ iste }) => {
  const adlar = ana.kisiler.map((k) => k.ad);
  for (const yol of ['/v1/disa/etiketler.csv?lang=en', '/v1/disa/oee.csv?gun=30&lang=en']) {
    const r = await iste(yol);
    let t = r.govde;
    for (const ad of adlar) t = t.replaceAll(ad, '');
    assert.doesNotMatch(t.replaceAll('Arıza Defteri', ''), /[çğıöşüÇĞİÖŞÜ]|evet|Etiket no|Performans/, yol);
    assert.doesNotMatch(r.basliklar.get('content-disposition'), /etiketler/);
  }
  assert.match((await iste('/v1/disa/etiketler.csv')).govde, /Etiket no;.*;İlk hedef;Erteleme/);
});

const a3 = (tur, tip, ek = {}) => {
  const t = ana.arizaTurleri.find((x) => x.kod === tur);
  return a3Taslagi({ tur, turBilgi: { ...t, tipAd: ana.tipler[t.tip].ad }, kayitlar: RTHID.kayitlar, pareto: OZET.pareto, guvenilirlik: GUV.turler.find((x) => x.tur === tur),
    aralik: GUV.tipler.find((x) => x.tip === tip), bulgular: BULGU.bulgular, donemGun: 180, ...ek });
};

test('A3 toplamları: ekipman, vardiya, gün ve çözen satırlarının her biri arıza sayısını verir', () => {
  const a = a3('RT-HID', 'reach_truck');
  for (const satir of a.bolumler[2].metin) {
    const toplam = satir.slice(satir.indexOf(':') + 1).split(', ').reduce((t, p) => t + Number(/\((\d+)\)$/.exec(p)[1]), 0);
    assert.equal(toplam, RTHID.kayitlar.length, satir);
  }
});

test('A3: hedef 90 günlük ortalamayla kurulur; listede olan madde için "ekle" denmez; yüzdeye ek takılmaz', () => {
  const a = a3('RT-HID', 'reach_truck');
  const saat = RTHID.kayitlar.reduce((t, k) => t + (k.sure_dk ?? 0), 0) / 60 / 2; // 180 gün → 90 gün
  const tr = (x) => x.toLocaleString('tr-TR', { maximumFractionDigits: 1 });
  assert.ok(a.bolumler[4].metin[0].includes(`${tr(saat)} saat olan duruşu ${tr(saat / 2)} saate`), a.bolumler[4].metin[0]);
  assert.match(a.bolumler[5].metin.join(' '), /ilgili madde var \("Zeminde ve direkte yağ izi yok/);
  assert.doesNotMatch(JSON.stringify(a), /%\d+'/);
});

test('A3 İngilizcede Türkçe metin bırakmaz', () => {
  const adlar = ana.kisiler.map((k) => k.ad);
  for (const [tur, tip] of [['RT-HID', 'reach_truck'], ['SR-TRY', 'sorter'], ['RT-MAS', 'reach_truck']]) {
    let t = dilde('en', () => JSON.stringify(a3(tur, tip).bolumler));
    for (const ad of adlar) t = t.replaceAll(ad, '');
    assert.doesNotMatch(t.replaceAll('Nabız', ''), /[çğıöşüÇĞİÖŞÜ]|Ekipman|Vardiya|rastgele|Bulgu|Cuma|%\d/, tur);
  }
});

test('örnek veri kuralla aynı: duran ekipmanın hedefi en çok ertesi gün', () => {
  for (let i = 0; i < 20; i++) {
    for (const e of ornekGecmis(ana, anMs(gunEkle('2026-12-01', i), 22)).etiketler.filter((x) => x.durus)) assert.ok(e.hedef <= gunEkle(istanbulGunu(e.olusturma), 1), JSON.stringify(e));
  }
});

test('sabah bildirimi açıklamayı kelime ortasında kesmez', () => {
  const uzun = 'Çalışırken fark edildi: Direk zinciri bir tarafta gevşek ve makarada takılıyor';
  const o = sabahOzeti({ gecikenler: [{ ekipman: 'RT-04', aciklama: uzun, hedef: '2026-11-20', gecikmeGun: 4, sorumluAd: 'Serkan Aydın' }], sorumsuzKirmizilar: [], sorumluYuku: [] }, { bugun: '2026-11-24' });
  const parca = /RT-04 (.*?) · /.exec(o.metin)[1];
  assert.ok(parca.endsWith('…'));
  assert.ok(uzun.startsWith(`${parca.slice(0, -1)} `), parca);
});

// --- Yeniden denetim (düzeltmeyi yapmamış ajan): düzeltmelerin getirdiği üç hata ---

dene('aynı ekipmanda çakışan duruş iki kez kaydedilmez', {}, async ({ servis }) => {
  const g = (ek) => servis.durusKaydet('ana', { ekipman: 'FL-02', tur: 'FL-FRN', kisi: 'K-O01', sureDk: 60, ...ek });
  const saat = (dk) => new Date(SIMDI - dk * 60e3 + 3 * 3600e3).toISOString().slice(0, 16);
  g({ baslangic: saat(300) });
  for (const ek of [{ baslangic: saat(300) }, { baslangic: saat(270) }, { baslangic: saat(330) }, { baslangic: saat(310), devam: true }]) assert.throws(() => g(ek), { kod: 'cakisiyor' });
  g({ baslangic: saat(240) });   // uç uca iki ayrı duruş olur
});

test('girilen duruş performansı şişirmez: duran makine üretmez', () => {
  const gun = '2026-11-24';
  const hiz = 20, tipler = { forklift: { idealHiz: hiz, vardiyalar: [1, 2, 3] } };
  const satir = { gun, vardiya: 1, ekipman: 'FL-01', tip: 'forklift', planli_dk: 400, durus_dk: 0, uretilen: (400 / 60) * hiz * 0.8, hatali: 2 };
  const y = oee.durusEkle([satir], [{ ekipman: 'FL-01', kayip: 'ariza', baslangic: anMs(gun, 9), bitis: anMs(gun, 14) }], { ekipmanlar: ana.ekipmanlar, tipler, simdi: anMs(gun, 23) });
  const [once, sonra] = [oee.oeeTopla([satir], tipler), oee.oeeTopla(y, tipler)];
  assert.equal(sonra.performans, once.performans);
  assert.equal(sonra.kalite, once.kalite);
  assert.ok(sonra.oee < once.oee && sonra.uyari === null);
});
