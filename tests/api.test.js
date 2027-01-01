// HTTP: deneme alanı, yalıtım, kontrol ve etiket akışı, yetki, fotoğraf denetimi, sınırlar, kurum girişi, MCP.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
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
const MCP = 'm'.repeat(40);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7), Buffer.from([0xff, 0xd9])]);

async function kur(ek = {}, { anaSuz = null, saat = null } = {}) {
  const config = loadConfig({ MOD: 'demo', DATA_DIR: mkdtempSync(join(tmpdir(), 'nabiz-api-')), APP_URL: 'https://nabiz.ornek.test/', SITE_SIFRESI: SIFRE, MCP_ENABLED: 'true', MCP_ANAHTARLARI: MCP, ...ek });
  assert.deepEqual(config.errors, []);
  const store = openStore(join(config.dataDir, 'n.db'));
  const ariza = arizaDefteriIstemcisi({});
  const ana = anaVeriKaynagi({ store, ariza, kok });
  const anaAl = anaSuz ? (() => { const v = anaSuz(structuredClone(ana.al())); return () => v; })() : ana.al;
  // saat: { an } nesnesi verilirse test saati oynatabilir (vardiya devri gibi saate bağlı kurallar için)
  const app = createApp({ config, store, ana: anaAl, ariza, simdi: () => saat?.an ?? SIMDI });
  app.ornekKaynagi(() => ornekGecmis(ana.al(), saat?.an ?? SIMDI));
  const server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const adres = `http://127.0.0.1:${server.address().port}`;
  /** Basit tarayıcı: çerezleri saklar. */
  const tarayici = () => {
    const cerez = new Map();
    return async (yol, o = {}) => {
      const headers = { ...(o.headers || {}) };
      if (cerez.size) headers.cookie = [...cerez].map(([k, v]) => `${k}=${v}`).join('; ');
      if (o.json) { headers['content-type'] = 'application/json'; o.body = JSON.stringify(o.json); }
      const r = await fetch(adres + yol, { method: o.method || (o.body ? 'POST' : 'GET'), headers, body: o.body });
      for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const [k, v] = kv.split('='); if (v) cerez.set(k, v); else cerez.delete(k); }
      const tur = r.headers.get('content-type') || '';
      return { durum: r.status, basliklar: r.headers, govde: tur.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()), cerez };
    };
  };
  return { tarayici, store, kapat: () => new Promise((r) => server.close(r)) };
}

test('deneme alanı: ilk istekte açılır, örnek geçmişle dolar, çerez güvenli; ziyaretçiler birbirini görmez', async () => {
  const { tarayici, kapat } = await kur();
  try {
    const a = tarayici(), b = tarayici();
    const s = await a('/v1/baslangic');
    assert.equal(s.durum, 200);
    assert.equal(s.govde.demo, true);
    assert.match(s.basliklar.getSetCookie()[0], /nabiz_alan=[A-Za-z0-9_-]{24}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure/);
    for (const h of ['content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy']) assert.ok(s.basliklar.get(h), h);
    const o = await a('/v1/ozet');
    assert.ok(o.govde.uyum.beklenen > 0, 'örnek geçmiş yüklenmeli');
    const e = await a('/v1/etiket', { json: { ekipman: 'FL-01', renk: 'beyaz', aciklama: 'akü kablosu', kisi: 'K-O01' } });
    assert.equal(e.durum, 201);
    await b('/v1/baslangic');
    assert.equal((await b(`/v1/etiket/${e.govde.id}`)).durum, 404, 'başka ziyaretçinin etiketi görünmez');
    assert.equal((await tarayici()('/v1/ekipman')).durum, 401, 'alansız istek reddedilir');
  } finally { await kapat(); }
});

test('kontrol: eksik madde 400, bilinmeyen kişi 400; sorunlu madde etiket önerisi döner', async () => {
  const { tarayici, kapat } = await kur();
  try {
    const a = tarayici();
    await a('/v1/baslangic');
    const liste = (await a('/v1/ekipman/RT-03')).govde.kontrolListesi;
    const sonuc = liste.map((m) => ({ madde: m.kod, durum: m.kod === 'hidrolik' ? 'nok' : 'ok' }));
    assert.equal((await a('/v1/kontrol', { json: { ekipman: 'RT-03', kisi: 'K-O01', sonuc: sonuc.slice(1) } })).durum, 400);
    assert.equal((await a('/v1/kontrol', { json: { ekipman: 'RT-03', kisi: 'K-YOK', sonuc } })).durum, 400);
    assert.equal((await a('/v1/kontrol', { json: { ekipman: 'XX-99', kisi: 'K-O01', sonuc } })).durum, 404);
    const k = await a('/v1/kontrol', { json: { ekipman: 'RT-03', kisi: 'K-O01', sonuc } });
    assert.equal(k.durum, 201);
    assert.deepEqual(k.govde.sorunlu.map((m) => [m.kod, m.renk, m.tur]), [['hidrolik', 'kirmizi', 'RT-HID']]);
    const kart = await a('/v1/ekipman/RT-03');
    assert.equal(kart.govde.buVardiya.id, k.govde.kontrol.id);
  } finally { await kapat(); }
});

test('bağlantısız kontrol: aynı istemciId bir kez yazılır; saat telefonda bitirilen andır; 12 saatten eskisi reddedilir', async () => {
  const { tarayici, kapat } = await kur();
  try {
    const a = tarayici();
    await a('/v1/baslangic');
    const liste = (await a('/v1/ekipman/FL-02')).govde.kontrolListesi;
    const sonuc = liste.map((m) => ({ madde: m.kod, durum: 'ok' }));
    const bitis = SIMDI - 2 * 3_600_000;                       // 2 saat önce, raf arasında bağlantısız bitirildi
    const govde = { ekipman: 'FL-02', kisi: 'K-O01', sonuc, istemciId: 'a1b2c3d4-0001', baslangicMs: bitis - 90_000, bitisMs: bitis };
    const ilk = await a('/v1/kontrol', { json: govde });
    assert.equal(ilk.durum, 201);
    assert.equal(ilk.govde.tekrar, false);
    assert.equal(ilk.govde.kontrol.sureSn, 90);
    assert.equal(ilk.govde.kontrol.bitis.slice(11, 16), '08:30');   // sunucuya ulaştığı 10:30 değil
    const ikinci = await a('/v1/kontrol', { json: govde });     // bağlantı gelince kuyruk yeniden gönderdi
    assert.equal(ikinci.govde.tekrar, true);
    assert.equal(ikinci.govde.kontrol.id, ilk.govde.kontrol.id);
    // Ön test 18 Aralık 2026: 12 saatten eski kontrol eskiden "şimdi"ye yazılıyor, bakılmamış vardiya kontrol edilmiş görünüyordu
    const once = (await a('/v1/ekipman/FL-02')).govde.sonKontroller.map((k) => k.id);
    const eski = await a('/v1/kontrol', { json: { ...govde, istemciId: 'a1b2c3d4-0002', baslangicMs: SIMDI - 13 * 3_600_000, bitisMs: SIMDI - 13 * 3_600_000 } });
    assert.deepEqual([eski.durum, eski.govde.kod], [422, 'eski']);
    assert.deepEqual((await a('/v1/ekipman/FL-02')).govde.sonKontroller.map((k) => k.id), once, 'eski kontrol bu vardiyaya yazılmaz');
    const istemcisiz = await a('/v1/kontrol', { json: { ekipman: 'FL-02', kisi: 'K-O01', sonuc, bitisMs: bitis } });
    assert.equal(istemcisiz.govde.kontrol.bitis.slice(11, 16), '10:30'); // istemciId yoksa eski kural: sunucu saati
    assert.equal((await a('/v1/kontrol', { json: { ...govde, istemciId: 'kisa' } })).durum, 400);
    assert.equal((await a('/v1/kontrol', { json: { ...govde, istemciId: "x'; DROP TABLE kontrol;--" } })).durum, 400);
  } finally { await kapat(); }
});

test('ön test (18 Aralık 2026): bir kişi aynı anda iki ekipmanı kontrol edemez; çakışan başlangıç önceki bitişe çekilir', async () => {
  const { tarayici, kapat } = await kur();
  try {
    const a = tarayici();
    await a('/v1/baslangic');
    const sonuc = (kod) => ({ ekipman: kod, kisi: 'K-O02', sonuc: [] });
    const liste = (await a('/v1/ekipman/FL-01')).govde.kontrolListesi.map((m) => ({ madde: m.kod, durum: 'ok' }));
    const gonder = (kod, bas, bit, id) => a('/v1/kontrol', { json: { ...sonuc(kod), sonuc: liste, istemciId: `cakisma-${id}`, baslangicMs: bas, bitisMs: bit } });
    // Üç formu birden açıp (10:20) art arda kaydeden operatör: her biri eskiden 10 dakika sürmüş görünüyordu
    const ilk = await gonder('FL-01', SIMDI - 600_000, SIMDI - 120_000, 1);
    assert.equal(ilk.govde.kontrol.sureSn, 480);
    const ikinci = await gonder('FL-02', SIMDI - 600_000, SIMDI - 60_000, 2);
    assert.equal(ikinci.durum, 201);
    assert.equal(ikinci.govde.kontrol.sureSn, 60, 'başlangıç FL-01 kontrolünün bitişine çekilir');
    assert.equal(ikinci.govde.kontrol.baslangic, ilk.govde.kontrol.bitis);
    // Bitişi de başka kontrolün içinde kalan kayıt: o kişi o an başka ekipmanın başındaydı
    const ic = await gonder('FL-03', SIMDI - 300_000, SIMDI - 200_000, 3);
    assert.deepEqual([ic.durum, ic.govde.kod], [409, 'cakisiyor']);
    // Sıralı kontroller ve başka kişinin aynı saatteki kontrolü etkilenmez
    const sonra = await gonder('FL-04', SIMDI - 50_000, SIMDI, 4);
    assert.equal(sonra.govde.kontrol.sureSn, 50);
    const baska = await a('/v1/kontrol', { json: { ekipman: 'FL-05', kisi: 'K-O03', sonuc: liste, istemciId: 'cakisma-5', baslangicMs: SIMDI - 600_000, bitisMs: SIMDI - 60_000 } });
    assert.equal(baska.govde.kontrol.sureSn, 540);
  } finally { await kapat(); }
});

test('kırmızı etiket: benzetim gönderimleri; operatör kapatamaz, teknisyen kapatır; ikinci kapatma 409', async () => {
  const { tarayici, kapat } = await kur();
  try {
    const a = tarayici();
    await a('/v1/baslangic');
    assert.equal((await a('/v1/etiket', { json: { ekipman: 'RT-03', renk: 'beyaz', aciklama: 'x', kisi: 'K-O01', durus: true, tur: 'RT-HID' } })).durum, 400, 'duran ekipman beyazla bildirilmez');
    assert.equal((await a('/v1/etiket', { json: { ekipman: 'RT-03', renk: 'kirmizi', aciklama: 'x', kisi: 'K-O01', durus: true } })).durum, 400, 'tür gerekli');
    assert.equal((await a('/v1/etiket', { json: { ekipman: 'RT-03', renk: 'kirmizi', aciklama: 'x', kisi: 'K-O01', tur: 'FL-HID' } })).durum, 400, 'tür ekipmana ait değil');
    const e = await a('/v1/etiket', { json: { ekipman: 'RT-03', renk: 'kirmizi', madde: 'hidrolik', aciklama: 'Direkte yağ', kisi: 'K-O01', durus: true } });
    assert.equal(e.durum, 201);
    assert.deepEqual(e.govde.gonderimler.map((g) => [g.hedef, g.durum]), [['ariza_bildir', 'benzetim']], 'yalnız Arıza Defteri; Pusula\'ya gitmez');
    assert.equal(e.govde.gonderimler[0].govde.tur, 'RT-HID');
    assert.equal(e.govde.hedef, '2026-11-25', 'ekipmanı durduran kırmızı: ertesi gün');
    assert.equal(e.govde.sorumlu, null, 'kırmızı etiketin sorumlusu sonra atanır');
    const k1 = await a(`/v1/etiket/${e.govde.id}/kapat`, { json: { kisi: 'K-O01', not: 'x' } });
    assert.equal(k1.durum, 403);
    const k2 = await a(`/v1/etiket/${e.govde.id}/kapat`, { json: { kisi: 'K-SAYDIN', not: 'Conta değişti' } });
    assert.equal(k2.durum, 200);
    assert.equal(k2.govde.durum, 'kapali');
    assert.deepEqual(k2.govde.gonderimler.map((g) => g.hedef), ['ariza_bildir', 'ariza_kapat']);
    assert.equal((await a(`/v1/etiket/${e.govde.id}/kapat`, { json: { kisi: 'K-SAYDIN', not: 'tekrar' } })).durum, 409);
    const beyaz = await a('/v1/etiket', { json: { ekipman: 'FL-01', renk: 'beyaz', aciklama: 'soket gevşek', kisi: 'K-O02' } });
    assert.equal(beyaz.govde.gonderimler.length, 0, 'beyaz etiket hiçbir yere gitmez');
    assert.equal(beyaz.govde.sorumlu, 'K-O02', 'beyazın sorumlusu açan operatör');
    assert.equal(beyaz.govde.hedef, '2026-12-01', 'beyaz: 7 gün');
    assert.equal((await a(`/v1/etiket/${beyaz.govde.id}/kapat`, { json: { kisi: 'K-O02', not: 'sıkıldı' } })).durum, 200, 'operatör beyazı kapatır');
  } finally { await kapat(); }
});

test('sorumlu ve hedef tarih: kurallar, atama yetkisi, gecikme, filtreler ve özet', async () => {
  const { tarayici, kapat } = await kur();
  try {
    const a = tarayici();
    await a('/v1/baslangic');
    const ac = (g) => a('/v1/etiket', { json: { yineDeAc: true, ekipman: 'SR-01', renk: 'kirmizi', aciklama: 'klape geç açılıyor', kisi: 'K-O01', ...g } });
    assert.equal((await ac({ sorumlu: 'K-O02' })).durum, 400, 'kırmızının sorumlusu teknisyen olmalı');
    assert.equal((await ac({ sorumlu: 'K-EYILDIRIM' })).durum, 400, 'mühendislik yöneticisi sorumlu yapılmaz');
    assert.equal((await ac({ hedefTarih: '2026-11-23' })).durum, 400, 'geçmiş tarih olmaz');
    assert.equal((await ac({ hedefTarih: '2027-11-24' })).durum, 400, 'yanlış yıl yakalanır (en çok 90 gün)');
    assert.equal((await ac({ hedefTarih: '24.11.2026' })).durum, 400);
    // Emniyet maddesi (acil stop): beyaz olmaz; kırmızı açılınca ekipman duruyor sayılır, hedef aynı gün
    assert.equal((await ac({ renk: 'beyaz', madde: 'acil' })).durum, 400);
    const em = await ac({ madde: 'acil', tur: null });
    assert.equal(em.durum, 201);
    assert.deepEqual([em.govde.emniyet, em.govde.durus, em.govde.hedef], [true, true, '2026-11-24']);
    assert.equal(em.govde.gonderimler[0]?.hedef, 'ariza_bildir', 'emniyet arızası Arıza Defteri\'ne de düşer');
    // Operatör kırmızıda sorumlu/hedef seçemez (bakım belirler); "kimi çağırdım" notu düşer
    const opSorumlu = await ac({ sorumlu: 'K-MKAYA' });
    assert.equal(opSorumlu.durum, 400);
    assert.match(opSorumlu.govde.hata, /bakım ekibi/);
    assert.equal((await ac({ hedefTarih: '2026-11-25' })).durum, 400, 'operatör kırmızıda hedef seçemez');
    assert.equal((await ac({ cagrilan: 'K-O02' })).durum, 400, 'çağrılan teknisyen ya da mühendislik yöneticisi olmalı');
    const cag = await ac({ cagrilan: 'K-MKAYA' });
    assert.equal(cag.durum, 201);
    assert.deepEqual([cag.govde.cagrilan, cag.govde.cagrilanAd, cag.govde.sorumlu], ['K-MKAYA', 'Murat Kaya', null], 'çağırmak atama değildir');
    const e = await ac({ kisi: 'K-EYILDIRIM', sorumlu: 'K-MKAYA', hedefTarih: '2026-11-24' });
    assert.equal(e.durum, 201);
    assert.equal(e.govde.sorumluAd, 'Murat Kaya');
    assert.equal(e.govde.gecikti, false, 'hedef günü içinde gecikmiş sayılmaz');
    const varsayilan = await ac({});
    assert.equal(varsayilan.govde.hedef, '2026-11-27', 'kırmızı: 3 gün');
    const yol = `/v1/etiket/${varsayilan.govde.id}/ata`;
    assert.equal((await a(yol, { json: { kisi: 'K-O01', sorumlu: 'K-SAYDIN' } })).durum, 403, 'operatör atayamaz');
    assert.equal((await a(yol, { json: { kisi: 'K-EYILDIRIM' } })).durum, 400, 'boş istek');
    const at = await a(yol, { json: { kisi: 'K-EYILDIRIM', sorumlu: 'K-SAYDIN', hedefTarih: '2026-11-26' } });
    assert.equal(at.durum, 200);
    assert.deepEqual([at.govde.sorumlu, at.govde.hedef], ['K-SAYDIN', '2026-11-26']);
    const kaldir = await a(yol, { json: { kisi: 'K-SAYDIN', sorumlu: null } });
    assert.deepEqual([kaldir.govde.sorumlu, kaldir.govde.hedef], [null, '2026-11-26'], 'yalnız verilen alan değişir');

    // Gecikme: hedef tarih geçmişe girilemez (kural), bu yüzden ziyaretçi alanına yüklenen 7 günlük örnek geçmişteki
    // açık etiketlere bakılır.
    const tum = await a('/v1/etiket?durum=acik');
    const geciken = await a('/v1/etiket?durum=acik&geciken=1');
    assert.ok(geciken.govde.etiketler.length >= 1, 'örnek veride geciken etiket olmalı (vitrin bunu gösterir)');
    assert.ok(geciken.govde.etiketler.every((x) => x.gecikti && x.gecikmeGun >= 1));
    assert.equal(geciken.govde.etiketler.length, tum.govde.etiketler.filter((x) => x.gecikti).length);
    const benim = await a('/v1/etiket?durum=acik&sorumlu=K-MKAYA');
    assert.ok(benim.govde.etiketler.some((x) => x.id === e.govde.id) && benim.govde.etiketler.every((x) => x.sorumlu === 'K-MKAYA'));
    assert.equal((await a('/v1/etiket?sorumlu=K-YOK')).durum, 400);
    const o = await a('/v1/ozet', { headers: { 'x-nabiz-kisi': 'K-EYILDIRIM' } });   // kişi kırılımı yalnız şefe (18 Aralık 2026)
    assert.equal(o.govde.acik.geciken, geciken.govde.etiketler.length);
    assert.ok(o.govde.hizliKontrol.adet >= 0 && 'kisiler' in o.govde.hizliKontrol, 'hızlı kontrol göstergesi');
    assert.equal(o.govde.acik.sorumsuzKirmizi, tum.govde.etiketler.filter((x) => x.renk === 'kirmizi' && !x.sorumlu).length);
    assert.ok(o.govde.sorumluYuku.find((x) => x.kod === 'K-MKAYA').acik >= 1);
    const so = await a('/v1/sabah-ozeti');
    assert.equal(so.govde.gonderilecek, true, 'örnek veride geciken var');
    assert.match(so.govde.baslik, new RegExp(`sabah özeti: ${geciken.govde.etiketler.length} geciken etiket`));
    assert.equal(so.govde.baglanti, 'https://nabiz.ornek.test/#/etiketler?durum=acik&ek=geciken');
    const kapandi = await a(`/v1/etiket/${e.govde.id}/kapat`, { json: { kisi: 'K-MKAYA', not: 'Klape ayarlandı' } });
    assert.equal(kapandi.durum, 200);
    assert.equal((await a(`/v1/etiket/${e.govde.id}/ata`, { json: { kisi: 'K-EYILDIRIM', sorumlu: 'K-SAYDIN' } })).durum, 409, 'kapalı etiket atanmaz');
  } finally { await kapat(); }
});

test('fotoğraf: yalnız JPEG, boyut sınırı, başka sitenin isteği 403; okurken sıkı CSP', async () => {
  const { tarayici, kapat } = await kur();
  try {
    const a = tarayici();
    await a('/v1/baslangic');
    const e = await a('/v1/etiket', { json: { ekipman: 'FL-01', renk: 'beyaz', aciklama: 'x', kisi: 'K-O01' } });
    const yol = `/v1/etiket/${e.govde.id}/foto`;
    assert.equal((await a(yol, { body: Buffer.from('<svg onload=alert(1)>'.padEnd(200)), headers: { 'content-type': 'image/jpeg' } })).durum, 415, 'başlık baytları denetlenir');
    assert.equal((await a(yol, { body: JPEG, headers: { 'content-type': 'image/svg+xml' } })).durum, 415);
    assert.equal((await a(yol, { body: Buffer.alloc(1_600_000, 0xff), headers: { 'content-type': 'image/jpeg' } })).durum, 413);
    assert.equal((await a(yol, { body: JPEG, headers: { 'content-type': 'image/jpeg', origin: 'https://kotu.test' } })).durum, 403);
    assert.equal((await a(yol, { body: JPEG, headers: { 'content-type': 'image/jpeg', 'sec-fetch-site': 'cross-site' } })).durum, 403);
    assert.equal((await a(yol, { body: JPEG, headers: { 'content-type': 'image/jpeg', origin: 'https://nabiz.ornek.test' } })).durum, 201);
    const f = await a(yol);
    assert.equal(f.durum, 200);
    assert.equal(f.basliklar.get('content-type'), 'image/jpeg');
    assert.equal(f.basliklar.get('content-security-policy'), "default-src 'none'");
    assert.deepEqual(f.govde, JPEG);
  } finally { await kapat(); }
});

test('sınırlar: IP başına günlük alan, alan başına günlük etiket', async () => {
  const { tarayici, kapat } = await kur({ IP_GUNLUK_ALAN: '2' });
  try {
    assert.equal((await tarayici()('/v1/baslangic')).durum, 200);
    const a = tarayici();
    assert.equal((await a('/v1/baslangic')).durum, 200);
    assert.equal((await tarayici()('/v1/baslangic')).durum, 429);
    const sonuclar = [];
    for (let i = 0; i < 31; i++) sonuclar.push((await a('/v1/etiket', { json: { ekipman: 'FL-01', renk: 'beyaz', aciklama: `e${i}`, kisi: 'K-O01' } })).durum);
    assert.equal(sonuclar.at(-2), 201);
    assert.equal(sonuclar.at(-1), 429);
  } finally { await kapat(); }
});

test('kurum girişi: yanlış şifre 401, ağ başına 20 yanlıştan sonra 429; doğru girişler sayılmaz (NAT); doğru şifre kurum alanını açar', async () => {
  const { tarayici, kapat } = await kur();
  try {
    const a = tarayici();
    for (let i = 0; i < 4; i++) assert.equal((await a('/v1/giris', { json: { sifre: 'yanlis' } })).durum, 401);
    const g = await a('/v1/giris', { json: { sifre: SIFRE } });
    assert.equal(g.durum, 200);
    assert.match(g.basliklar.getSetCookie()[0], /nabiz_oturum=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=43200; Secure/);
    // Vardiya başı: aynı ağdan 30 doğru giriş (önceden 6. girişte 429 dönüyordu).
    for (let i = 0; i < 30; i++) assert.equal((await a('/v1/giris', { json: { sifre: SIFRE } })).durum, 200, `${i + 2}. doğru giriş`);
    for (let i = 4; i < 20; i++) assert.equal((await a('/v1/giris', { json: { sifre: 'yanlis' } })).durum, 401);
    assert.equal((await a('/v1/giris', { json: { sifre: SIFRE } })).durum, 429, '20 yanlıştan sonra ağ kapanır');
    const s = await a('/v1/baslangic');
    assert.equal(s.govde.demo, false);
    assert.equal(s.govde.sinirlar, null);
    assert.equal((await a('/v1/cikis', { json: {} })).durum, 200);
    assert.equal((await a('/v1/baslangic')).govde.demo, true, 'çıkınca deneme alanına döner');
  } finally { await kapat(); }
});

test('kurum modu: girişsiz hiçbir veri açılmaz; zayıf şifre ayarı reddedilir', async () => {
  // 19 Aralık 2026: kurumda varsayılan GIRIS=kisi (site şifresi gerekmez); ortak şifre açıkça GIRIS=site ister
  assert.ok(loadConfig({ MOD: 'kurum', GIRIS: 'site' }).errors.length);
  assert.ok(loadConfig({ MOD: 'kurum', GIRIS: 'site', SITE_SIFRESI: 'kisa' }).errors.length);
  const { tarayici, kapat } = await kur({ MOD: 'kurum', GIRIS: 'site' });
  try {
    const a = tarayici();
    // Oturumsuz açılış beklenen durum (giriş ekranı): 200 ve giris:true, hiçbir veri yok (24 Aralık 2026; önce 401'di)
    const s = await a('/v1/baslangic');
    assert.equal(s.durum, 200);
    assert.deepEqual(s.govde, { giris: true, girisModu: 'site', mod: 'kurum' }, 'yalnız giriş bilgisi döner, veri dönmez');
    assert.equal(s.basliklar.getSetCookie().length, 0, 'kurum modunda deneme alanı açılmaz');
    for (const uc of ['/v1/ekipman', '/v1/ozet', '/v1/bakim']) assert.equal((await a(uc)).durum, 401, `${uc}: korumalı uç yetkisiz isteğe 401 verir`);
  } finally { await kapat(); }
});

test('kişiye özel giriş (GH-011): PIN ile giriş, kayıt oturumdaki kişiye bağlanır, başkası adına kayıt reddedilir', async () => {
  assert.deepEqual(loadConfig({ MOD: 'kurum', GIRIS: 'kisi' }).errors, [], 'GIRIS=kisi için site şifresi gerekmez');
  const { tarayici, store, kapat } = await kur({ MOD: 'kurum', GIRIS: 'kisi', SITE_SIFRESI: '' });
  try {
    pinTanimla(store, 'K-O01', '135790');
    const a = tarayici();
    const g0 = await a('/v1/baslangic');
    assert.equal(g0.durum, 200);
    assert.equal(g0.govde.giris, true);
    assert.equal(g0.govde.girisModu, 'kisi', 'arayüz hangi giriş ekranını göstereceğini bilir');
    assert.equal((await a('/v1/giris', { json: { sifre: SIFRE } })).durum, 401, 'site şifresi artık işe yaramaz');
    assert.equal((await a('/v1/giris', { json: { kisi: 'K-O01', pin: '000000' } })).durum, 401);
    assert.match((await a('/v1/giris', { json: { kisi: 'K-O02', pin: '135790' } })).govde.hata, /henüz PIN/);
    const g = await a('/v1/giris', { json: { kisi: 'K-O01', pin: '135790' } });
    assert.equal(g.durum, 200);
    const s = await a('/v1/baslangic');
    assert.equal(s.govde.oturumKisi, 'K-O01');
    // Kişi gönderilmese de oturumdaki kişi yazılır.
    const e = await a('/v1/etiket', { json: { ekipman: 'FL-01', renk: 'beyaz', aciklama: 'akü kablosu' } });
    assert.equal(e.durum, 201);
    assert.equal(e.govde.kisi, 'K-O01');
    // Başkası adına (bir operatörün teknisyen adına kırmızı etiket kapatması gibi) kayıt reddedilir.
    const r = await a('/v1/etiket', { json: { ekipman: 'FL-01', renk: 'beyaz', aciklama: 'sahte', kisi: 'K-MKAYA' } });
    assert.equal(r.durum, 403);
    assert.match(r.govde.hata, /Başkası adına/);
    assert.equal((await a('/v1/pin')).durum, 403, 'PIN ekranı yalnız mühendislik yöneticisi');
    const iz = store.izListe();
    assert.ok(iz.some((x) => x.kaydeden === 'K-O01' && x.islem === '/v1/etiket' && x.adina === null));
  } finally { await kapat(); }
});

test('ön test (18 Aralık 2026): pasife alınan (ayrılan) kişi PIN\'iyle giremez, açık oturumu da kapanır', async () => {
  let veri;
  const { tarayici, store, kapat } = await kur({ MOD: 'kurum', GIRIS: 'kisi', SITE_SIFRESI: '' }, { anaSuz: (a) => (veri = a) });
  try {
    pinTanimla(store, 'K-O01', '135790');
    pinTanimla(store, 'K-O02', '246801');
    const a = tarayici();
    assert.equal((await a('/v1/giris', { json: { kisi: 'K-O01', pin: '135790' } })).durum, 200);
    assert.equal((await a('/v1/etiket')).durum, 200);
    veri.kisiler.find((k) => k.kod === 'K-O01').pasif = true;   // Arıza Defteri Tanımlar'da ayrıldı
    const okuma = await a('/v1/etiket');
    assert.deepEqual([okuma.durum, okuma.govde.kod], [401, 'giris'], 'açık oturum okuyamaz');
    assert.equal((await a('/v1/kontrol', { json: { ekipman: 'FL-01', sonuc: [] } })).durum, 401);
    const b = tarayici();
    veri.kisiler.find((k) => k.kod === 'K-O02').pasif = true;
    const g = await b('/v1/giris', { json: { kisi: 'K-O02', pin: '246801' } });
    assert.deepEqual([g.durum, g.govde.kod], [403, 'pasif'], 'doğru PIN de olsa giriş yok');
    assert.equal((await b('/v1/giris', { json: { kisi: 'K-O02', pin: '000000' } })).durum, 401, 'yanlış PIN pasifliği ele vermez');
  } finally { await kapat(); }
});

test('kişiye özel giriş: mühendislik yöneticisi vekaleten kayıt açar (izde görünür), PIN yeniler; yeni PIN eski oturumu kapatır', async () => {
  const { tarayici, store, kapat } = await kur({ MOD: 'kurum', GIRIS: 'kisi' });
  try {
    pinTanimla(store, 'K-EYILDIRIM', '246810');
    pinTanimla(store, 'K-O03', '112233');
    const sef = tarayici(), op = tarayici();
    assert.equal((await sef('/v1/giris', { json: { kisi: 'K-EYILDIRIM', pin: '246810' } })).durum, 200);
    assert.equal((await op('/v1/giris', { json: { kisi: 'K-O03', pin: '112233' } })).durum, 200);
    const v = await sef('/v1/etiket', { json: { ekipman: 'FL-01', renk: 'beyaz', aciklama: 'operatör telefonsuz, mühendislik yöneticisi yazdı', kisi: 'K-O03' } });
    assert.equal(v.durum, 201);
    assert.equal(v.govde.kisi, 'K-O03');
    assert.ok(store.izListe().some((x) => x.kaydeden === 'K-EYILDIRIM' && x.adina === 'K-O03' && x.islem === '/v1/etiket'), 'vekalet izde');
    const p = await sef('/v1/pin', { json: { kisi: 'K-O03' } });
    assert.equal(p.durum, 200);
    assert.match(p.govde.pin, /^\d{6}$/);
    assert.equal((await op('/v1/baslangic')).govde.giris, true, 'PIN yenilenince eski oturum kapanır');
    assert.equal((await op('/v1/ekipman')).durum, 401, 'kapanan oturumla korumalı uç açılmaz');
    assert.equal((await op('/v1/giris', { json: { kisi: 'K-O03', pin: p.govde.pin } })).durum, 200);
    const iz = await sef('/v1/iz');
    assert.equal(iz.durum, 200);
    assert.ok(iz.govde.iz.some((x) => x.islem === 'pin' && x.adina === 'K-O03'));
  } finally { await kapat(); }
});

test('kişiye özel giriş: aynı kişiye 5 yanlış PIN sonrası farklı bağlantıdan da deneme kapanır', async () => {
  const { tarayici, store, kapat } = await kur({ MOD: 'kurum', GIRIS: 'kisi', DAKIKALIK_ISTEK: '1000' });
  try {
    pinTanimla(store, 'K-O05', '987654');
    const sonuc = [];
    for (let i = 0; i < 6; i++) sonuc.push((await tarayici()('/v1/giris', { json: { kisi: 'K-O05', pin: String(100000 + i) }, headers: { 'x-forwarded-for': `10.0.0.${i}` } })).durum);
    assert.deepEqual(sonuc, [401, 401, 401, 401, 401, 429], 'her deneme farklı IP; sınırı kişi sayacı koyar');
  } finally { await kapat(); }
});

test('PIN doğrulaması arka iş parçacığında; aynı anda gönderilen yanlışlar kişi sınırını yine doldurur (21 Aralık 2026)', async () => {
  // Hata defteri: "Ara katman küresel kilidi olay döngüsünde bekledi" (Emanet) ve "Aynı anda gönderilen PIN denemeleri
  // kilidi aştı" (Zimmet). scryptSync vardiya başında bütün istekleri bekletiyordu; await'e alınınca sayaç yarışa açılır.
  // Olay döngüsünde scryptSync kalmadığını ysfdurak.com güvenlik taramasının olay-dongusu kuralı denetler.
  const { tarayici, store, kapat } = await kur({ MOD: 'kurum', GIRIS: 'kisi', DAKIKALIK_ISTEK: '1000' });
  try {
    pinTanimla(store, 'K-O05', '987654');
    // 10 yanlış ve sonda doğru PIN AYNI ANDA: hepsi ön denetimi boş sayaçla geçer; doğru PIN'in özeti bittiğinde
    // yanlışlar sayılmış olur ve sınır yeniden sorulmazsa doğru PIN girerdi (5 denemelik sınır fiilen olmazdı).
    const hepsi = await Promise.all([...Array.from({ length: 10 }, (_, i) => ({ pin: String(200000 + i), ip: `10.1.0.${i}` })),
      { pin: '987654', ip: '10.1.1.1' }].map((d) =>
      tarayici()('/v1/giris', { json: { kisi: 'K-O05', pin: d.pin }, headers: { 'x-forwarded-for': d.ip } })));
    const dogru = hepsi.pop();
    assert.ok(hepsi.every((r) => [401, 429].includes(r.durum)), hepsi.map((r) => r.durum).join(','));
    assert.equal(dogru.durum, 429, 'aynı anda 10 yanlışla gelen doğru PIN de girmemeli');
    const sonra = await tarayici()('/v1/giris', { json: { kisi: 'K-O05', pin: '987654' }, headers: { 'x-forwarded-for': '10.1.1.2' } });
    assert.equal(sonra.durum, 429, 'sınır 15 dakika sürer');
  } finally { await kapat(); }
});

test('QR SVG ve MCP (salt okuma, kurum alanı)', async () => {
  const { tarayici, kapat } = await kur();
  try {
    const a = tarayici();
    const q = await a('/v1/qr/RT-03.svg');
    assert.equal(q.durum, 200);
    assert.match(q.govde.toString(), /^<svg/);
    assert.equal((await a('/v1/qr/XX-99.svg')).durum, 404);
    const rpc = (govde, anahtar = MCP) => a('/mcp', { json: govde, headers: { accept: 'application/json, text/event-stream', ...(anahtar ? { authorization: `Bearer ${anahtar}` } : {}) } });
    assert.equal((await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, null)).durum, 401);
    const l = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    assert.deepEqual(l.govde.result.tools.map((t) => t.name).sort(), ['a3_taslagi', 'bakim_durumu', 'ekipman_durumu', 'ekipman_karti', 'etiket_detayi', 'etiketleri_listele', 'guvenilirlik', 'oee_ve_kayiplar', 'otonom_bakim_olgunlugu', 'tpm_ozeti']);
    assert.ok(l.govde.result.tools.every((t) => t.annotations.readOnlyHint));
    // Tanınmayan alan her araçta reddedilir ve söylenir (MCP turu, 24 Aralık 2026)
    for (const { name } of l.govde.result.tools) assert.match(JSON.stringify((await rpc({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name, arguments: { boyle_bir_alan_yok: 1 } } })).govde), /boyle_bir_alan_yok.*Geçerli alanlar/, name);
    const c = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'ekipman_durumu', arguments: {} } });
    assert.equal(JSON.parse(c.govde.result.content[0].text).ekipmanlar.length, 18);
    const ol = await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'otonom_bakim_olgunlugu', arguments: {} } });
    const olg = JSON.parse(ol.govde.result.content[0].text);
    assert.equal(olg.tipler.length, 5);
    assert.ok(olg.tipler.every((t) => t.adimlar.length === 7 && t.adimlar.slice(4).every((x) => x.durum === 'olculmuyor')));
  } finally { await kapat(); }
});

test('Denetim 2026-12-02 kapasite: vardiya başında aynı şirket ağından (tek IP) 15 kişi girişli çalışır, 429 almaz; girişsiz istek IP başına sınırlı kalır', async () => {
  const { tarayici, store, kapat } = await kur({ DAKIKALIK_ISTEK: '20' });
  try {
    const { createHash, randomBytes } = await import('node:crypto');
    const anahtarlar = Array.from({ length: 15 }, () => { const a = randomBytes(32).toString('base64url'); store.oturumEkle(createHash('sha256').update(a).digest('hex'), SIMDI + 12 * 3600e3); return a; });
    let reddedilen = 0;
    for (const a of anahtarlar) for (let k = 0; k < 6; k++) { const r = await tarayici()('/v1/baslangic', { headers: { cookie: `nabiz_oturum=${a}` } }); if (r.durum === 429) reddedilen++; else assert.equal(r.govde.demo, false, 'oturum geçerli'); }
    assert.equal(reddedilen, 0, `girişli kullanıcılara ${reddedilen} kez 429`);
    const anonim = tarayici(); let sinir = false;
    for (let k = 0; k < 30; k++) if ((await anonim('/v1/baslangic')).durum === 429) { sinir = true; break; }
    assert.ok(sinir, 'girişsiz istek sınırsız kalmamalı');
  } finally { await kapat(); }
});

test('yük testi anahtarı: yalnız doğru anahtar sınırları atlar, anahtar tanımlı değilse başlık etkisiz', async () => {
  const ANAHTAR = 'y'.repeat(40);
  const yuk = { headers: { 'x-yuk-testi': ANAHTAR } };
  const { tarayici, kapat } = await kur({ DAKIKALIK_ISTEK: '10', IP_GUNLUK_ALAN: '1', YUK_TESTI_ANAHTARI: ANAHTAR });
  try {
    for (let i = 0; i < 3; i++) assert.equal((await tarayici()('/v1/baslangic', yuk)).durum, 200, 'IP başına günlük alan sınırı atlanır');
    const a = tarayici();
    for (let i = 0; i < 15; i++) assert.equal((await a('/v1/baslangic', yuk)).durum, 200, 'dakikalık sınır atlanır');
    const yanlis = [];
    for (let i = 0; i < 12; i++) yanlis.push((await a('/v1/baslangic', { headers: { 'x-yuk-testi': 'z'.repeat(40) } })).durum);
    assert.ok(yanlis.includes(429), 'yanlış anahtar sınıra girer');
  } finally { await kapat(); }
  const k = await kur({ DAKIKALIK_ISTEK: '10' });
  try {
    const a = k.tarayici(), sonuc = [];
    for (let i = 0; i < 12; i++) sonuc.push((await a('/v1/baslangic', yuk)).durum);
    assert.ok(sonuc.includes(429), 'anahtar tanımlı değilken başlık işe yaramaz');
  } finally { await k.kapat(); }
  assert.ok(loadConfig({ MOD: 'demo', DATA_DIR: tmpdir(), YUK_TESTI_ANAHTARI: 'kisa' }).errors.some((e) => e.startsWith('YUK_TESTI_ANAHTARI')));
});

/** Web kancası alıcısı: imzayı doğrular, olayları toplar (kurumun sistemi yerine). */
async function kancaAlicisi(sir) {
  const { createServer: sunucuKur } = await import("node:http");
  const { createHmac } = await import("node:crypto");
  const olaylar = [];
  const srv = sunucuKur(async (req, res) => {
    let govde = "";
    for await (const p of req) govde += p;
    const beklenen = "sha256=" + createHmac("sha256", sir).update(govde).digest("hex");
    olaylar.push({ imzaDogru: req.headers["x-imza"] === beklenen, tur: req.headers["x-olay"], kimlik: req.headers["x-olay-kimligi"], ...JSON.parse(govde) });
    res.writeHead(204); res.end();
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const bekle = async (n) => { for (let i = 0; i < 100 && olaylar.length < n; i++) await new Promise((r) => setTimeout(r, 20)); return olaylar; };
  return { url: `http://127.0.0.1:${srv.address().port}/kanca`, olaylar, bekle, kapat: () => srv.close() };
}

test('web kancası: kurum verisinde açılan etiket imzalı gider; demo alanındaki gitmez', async () => {
  const SIR = 'k'.repeat(40);
  const alici = await kancaAlicisi(SIR);
  const { tarayici, kapat } = await kur({ KANCA_URL: alici.url, KANCA_SIRRI: SIR });
  try {
    const demo = tarayici();
    await demo('/v1/baslangic'); // demo alanı ilk sayfa açılışında oluşur
    assert.equal((await demo('/v1/etiket', { json: { ekipman: 'FL-01', renk: 'beyaz', aciklama: 'demo etiketi', kisi: 'K-O01' } })).durum, 201);
    const kurum = tarayici();
    assert.equal((await kurum('/v1/giris', { json: { sifre: SIFRE } })).durum, 200);
    const e = await kurum('/v1/etiket', { json: { ekipman: 'RT-03', renk: 'kirmizi', aciklama: 'Direkte yağ izi var', kisi: 'K-O01' } });
    assert.equal(e.durum, 201);
    const olaylar = await alici.bekle(1);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(olaylar.length, 1, 'yalnız kurum verisindeki etiket');
    assert.equal(olaylar[0].tur, 'etiket_acildi');
    assert.deepEqual([olaylar[0].veri.id, olaylar[0].veri.ekipman, olaylar[0].veri.renk], [e.govde.id, 'RT-03', 'kirmizi']);
    assert.ok(olaylar[0].imzaDogru && olaylar[0].proje === 'nabiz');
  } finally { await kapat(); alici.kapat(); }
});

test('MCP varsayılan kapalı: MCP_ENABLED yazılmamışsa /mcp 404 (kurum kurulumu yapay zekâ bağlantısını kendisi açar)', async () => {
  for (const ek of [{ MCP_ENABLED: undefined, MCP_ANAHTARLARI: undefined }, { MOD: 'kurum', GIRIS: 'site', MCP_ENABLED: undefined, MCP_ANAHTARLARI: undefined }]) {
    const { tarayici, kapat } = await kur(ek);
    try {
      const iste = tarayici();
      assert.equal((await iste('/mcp', { json: {} })).durum, 404);
      assert.equal((await iste('/mcp/' + MCP, { json: {} })).durum, 404);
    } finally { await kapat(); }
  }
});

test('kör test (17 Aralık 2026): atanmış etiketi başka teknisyen kapatamaz; arıza duruşunu operatör bitiremez, bitiren kaydedilir', async () => {
  const { tarayici, kapat } = await kur();
  try {
    const a = tarayici();
    await a('/v1/baslangic');
    const e = await a('/v1/etiket', { json: { yineDeAc: true, ekipman: 'SR-01', renk: 'kirmizi', aciklama: 'klape geç açılıyor', kisi: 'K-O01' } });
    assert.equal(e.durum, 201);
    assert.equal((await a(`/v1/etiket/${e.govde.id}/ata`, { json: { kisi: 'K-EYILDIRIM', sorumlu: 'K-MKAYA' } })).durum, 200);
    const yanlis = await a(`/v1/etiket/${e.govde.id}/kapat`, { json: { kisi: 'K-SAYDIN', not: 'ayarlandı' } });
    assert.equal(yanlis.durum, 403, 'sorumlusu başkası olan etiketi kapatamaz');
    assert.equal((await a(`/v1/etiket/${e.govde.id}/kapat`, { json: { kisi: 'K-MKAYA', not: 'ayarlandı' } })).durum, 200);
    const beyaz = await a('/v1/etiket', { json: { yineDeAc: true, ekipman: 'FL-01', renk: 'beyaz', aciklama: 'soket gevşek', kisi: 'K-O01' } });
    assert.equal((await a(`/v1/etiket/${beyaz.govde.id}/kapat`, { json: { kisi: 'K-SAYDIN', not: 'sıktım' } })).durum, 403, 'operatörün kendi beyazını teknisyen kapatamaz');
    assert.equal((await a(`/v1/etiket/${beyaz.govde.id}/kapat`, { json: { kisi: 'K-EYILDIRIM', not: 'sıkıldı' } })).durum, 200, 'mühendislik yöneticisi kapatır');
    const d = await a('/v1/durus', { json: { ekipman: 'FL-02', tur: 'FL-HID', kisi: 'K-MKAYA', devam: true } });
    assert.equal(d.durum, 201);
    assert.equal((await a(`/v1/durus/${d.govde.id}/bitir`, { json: { kisi: 'K-O01', not: 'çalıştı' } })).durum, 403, 'arıza duruşunu operatör bitiremez');
    const b = await a(`/v1/durus/${d.govde.id}/bitir`, { json: { kisi: 'K-SAYDIN', not: 'hortum değişti' } });
    assert.equal(b.durum, 200);
    assert.equal(b.govde.bitiren, 'K-SAYDIN');
    const d2 = await a('/v1/durus', { json: { ekipman: 'FL-03', tur: 'FL-FRN', kisi: 'K-MKAYA', devam: true } });
    assert.equal((await a(`/v1/durus/${d2.govde.id}/bitir`, { json: { kisi: 'K-O01', not: 'ayar bitti' } })).durum, 200, 'ayar duruşunu operatör bitirir');
  } finally { await kapat(); }
});

test('aşamalar (17 Aralık 2026): üstlen → beklet (neden) → devam → çözüldü → açan onaylar ya da reddeder; süreler ayrı', async () => {
  const { tarayici, kapat } = await kur();
  try {
    const a = tarayici();
    await a('/v1/baslangic');
    const e = await a('/v1/etiket', { json: { yineDeAc: true, ekipman: 'RT-03', renk: 'kirmizi', madde: 'hidrolik', aciklama: 'yağ', kisi: 'K-O01', durus: true } });
    assert.equal(e.durum, 201);
    assert.equal(e.govde.asama, 'acik');
    const as = (g) => a(`/v1/etiket/${e.govde.id}/asama`, { json: g });
    assert.equal((await as({ kisi: 'K-O01', eylem: 'basla' })).durum, 403, 'operatör kırmızıyı üstlenemez');
    const b = await as({ kisi: 'K-SAYDIN', eylem: 'basla' });
    assert.equal(b.durum, 200);
    assert.deepEqual([b.govde.asama, b.govde.sorumlu], ['mudahale', 'K-SAYDIN'], 'teknisyen tek dokunuşla üstlenir');
    assert.equal((await as({ kisi: 'K-MKAYA', eylem: 'beklet', neden: 'parca' })).durum, 403, 'başkası bekletemez');
    assert.equal((await as({ kisi: 'K-SAYDIN', eylem: 'beklet' })).durum, 400, 'neden zorunlu');
    assert.equal((await as({ kisi: 'K-SAYDIN', eylem: 'beklet', neden: 'diger' })).durum, 400, '"diğer"de not zorunlu');
    assert.equal((await as({ kisi: 'K-SAYDIN', eylem: 'beklet', neden: 'parca', not: 'conta yok' })).govde.asama, 'beklemede');
    assert.equal((await as({ kisi: 'K-SAYDIN', eylem: 'devam' })).govde.asama, 'mudahale');
    const k = await a(`/v1/etiket/${e.govde.id}/kapat`, { json: { kisi: 'K-SAYDIN', not: 'conta değişti' } });
    assert.deepEqual([k.govde.durum, k.govde.asama], ['kapali', 'onay'], 'başkası kapatınca açanın onayına gider');
    assert.equal((await as({ kisi: 'K-SAYDIN', eylem: 'onayla' })).durum, 403, 'onarımı yapan kendi işini onaylamaz');
    assert.equal((await as({ kisi: 'K-O01', eylem: 'reddet' })).durum, 400, 'ret nedeni zorunlu');
    const r = await as({ kisi: 'K-O01', eylem: 'reddet', neden: 'hâlâ yağ damlıyor' });
    assert.deepEqual([r.govde.durum, r.govde.asama, r.govde.ret], ['acik', 'mudahale', 1], 'ret etiketi müdahaleye döndürür');
    assert.deepEqual(r.govde.gonderimler.map((g) => g.hedef), ['ariza_bildir', 'ariza_kapat', 'ariza_yeniden_ac'], 'duran ekipmanın arızası yeniden açılır, ikinci arıza bildirilmez (NB-07)');
    await a(`/v1/etiket/${e.govde.id}/kapat`, { json: { kisi: 'K-SAYDIN', not: 'hortum da değişti' } });
    const o = await as({ kisi: 'K-O01', eylem: 'onayla' });
    assert.deepEqual([o.govde.durum, o.govde.asama], ['kapali', 'kapali']);
    assert.ok(o.govde.sureler.beklemeDk >= 0 && o.govde.sureler.isDk >= 0 && 'parca' in o.govde.sureler.beklemedeNeden, 'süreler ve bekleme nedeni');
    assert.equal(o.govde.sureler.ret, 1);
    // açan operatör kendi beyazını kapatınca onay gerekmez
    const w = await a('/v1/etiket', { json: { yineDeAc: true, ekipman: 'FL-01', renk: 'beyaz', aciklama: 'soket', kisi: 'K-O01' } });
    const wk = await a(`/v1/etiket/${w.govde.id}/kapat`, { json: { kisi: 'K-O01', not: 'sıktım' } });
    assert.equal(wk.govde.asama, 'kapali');
  } finally { await kapat(); }
});

test('tanımlar (17 Aralık 2026): kontrol listesini mühendislik yöneticisi değiştirir; kaldırılan madde pasif kalır; Excel CSV içe/dışa', async () => {
  const { tarayici, kapat } = await kur();
  try {
    const a = tarayici();
    const b0 = await a('/v1/baslangic');
    const fl = b0.govde.kontrolListeleri.forklift;
    const yeni = [...fl.filter((m) => m.kod !== 'ikaz'), { metin: 'Ayna ve kamera temiz', renk: 'beyaz' }];
    assert.equal((await a('/v1/tanimlar/kontrol', { json: { kisi: 'K-O01', tip: 'forklift', liste: yeni } })).durum, 403, 'operatör değiştiremez');
    assert.equal((await a('/v1/tanimlar/kontrol', { json: { kisi: 'K-EYILDIRIM', tip: 'forklift', liste: [{ metin: 'x', renk: 'beyaz' }] } })).durum, 400, 'kısa metin');
    assert.equal((await a('/v1/tanimlar/kontrol', { json: { kisi: 'K-EYILDIRIM', tip: 'forklift', liste: [{ metin: 'Lastik sağlam', renk: 'beyaz', tur: 'RT-HID' }] } })).durum, 400, 'başka tipin türü');
    // Listede hiç olmayan madde onaysız kapanmaz (K2, 27 Aralık 2026): aynı liste onayla yeniden gönderilir
    const onaysiz = await a('/v1/tanimlar/kontrol', { json: { kisi: 'K-EYILDIRIM', tip: 'forklift', liste: yeni } });
    assert.equal(onaysiz.durum, 200);
    assert.equal(!!onaysiz.govde.kontrolListeleri.forklift.find((m) => m.kod === 'ikaz').pasif, false, 'onaysız kapanmadı');
    assert.deepEqual(onaysiz.govde.kapanacak.kapanacak, ['forklift/ikaz']);
    const k = await a('/v1/tanimlar/kontrol', { json: { kisi: 'K-EYILDIRIM', tip: 'forklift', liste: yeni, kapatOnay: ['forklift/ikaz'] } });
    assert.equal(k.durum, 200);
    assert.equal(k.govde.kontrolListeleri.forklift.filter((m) => m.metin === 'Ayna ve kamera temiz').length, 1, 'aynı madde ikinci gönderimde çoğalmaz');
    const l = k.govde.kontrolListeleri.forklift;
    assert.ok(l.find((m) => m.kod === 'ikaz')?.pasif, 'kaldırılan madde pasif kalır');
    assert.ok(l.find((m) => m.metin === 'Ayna ve kamera temiz')?.kod, 'yeni maddeye kod üretilir');
    const b1 = await a('/v1/baslangic');
    assert.ok(!b1.govde.kontrolListeleri.forklift.some((m) => m.kod === 'ikaz'), 'kontrolde pasif madde sorulmaz');
    assert.ok(b1.govde.kontrolListeleri.forklift.some((m) => m.metin === 'Ayna ve kamera temiz'));
    // başka ziyaretçinin listesi değişmez
    const b = tarayici();
    assert.ok((await b('/v1/baslangic')).govde.kontrolListeleri.forklift.some((m) => m.kod === 'ikaz'));
    // emniyet maddesi kırmızıya zorlanır
    const em = await a('/v1/tanimlar/kontrol', { json: { kisi: 'K-EYILDIRIM', tip: 'strec', liste: [{ metin: 'Kapak kilidi çalışıyor', renk: 'beyaz', emniyet: true }] } });
    assert.equal(em.govde.kontrolListeleri.strec.find((m) => m.metin === 'Kapak kilidi çalışıyor').renk, 'kirmizi');
    // CSV: Türkçe başlık, ";" ayraç; hatalı satır hiçbir şey yazmaz
    const csv = '\uFEFFTip;Kod;Madde;Renk;Emniyet;Arıza türü;Durum\r\nForklift;fren;Fren tutuyor;kırmızı;evet;FL-FRN;aktif\r\nforklift;;"Çatal ""uçları"" sağlam";beyaz;hayır;;aktif\r\n';
    const dene = await a('/v1/tanimlar/kontrol/ice', { json: { kisi: 'K-EYILDIRIM', csv, dene: true } });
    assert.equal(dene.durum, 200);
    assert.deepEqual(dene.govde.ozet.find((x) => x.tip === 'forklift').aktif, 2);
    const kotu = await a('/v1/tanimlar/kontrol/ice', { json: { kisi: 'K-EYILDIRIM', csv: csv + 'uçak;x;Kanat sağlam;beyaz;;;\r\n' } });
    assert.equal(kotu.durum, 400);
    assert.match(kotu.govde.hata, /4\. satır/);
    // Dosyada olmayan maddeler ancak denemede gösterilen liste onaylanınca pasif olur (27 Aralık 2026)
    const ice = await a('/v1/tanimlar/kontrol/ice', { json: { kisi: 'K-EYILDIRIM', csv, kapatOnay: dene.govde.kapanacak.kapanacak } });
    assert.equal(ice.durum, 200);
    assert.equal(ice.govde.kontrolListeleri.forklift.filter((m) => !m.pasif).length, 2);
    assert.ok(ice.govde.kontrolListeleri.forklift.find((m) => m.metin === 'Çatal "uçları" sağlam'));
    const disa = await a('/v1/disa/kontrol-listeleri.csv');
    assert.equal(disa.durum, 200);
    // varsayılana dönüş
    const v = await a('/v1/tanimlar/kontrol/varsayilan', { json: { kisi: 'K-EYILDIRIM', tip: 'forklift' } });
    assert.ok(v.govde.kontrolListeleri.forklift.some((m) => m.kod === 'ikaz' && !m.pasif));
  } finally { await kapat(); }
});

test('Hazır listeye dönmek, kurumun daha önce kaldırdığı kendi maddesini silmez (kör test 1 Ocak 2027)', async () => {
  const { tarayici, kapat } = await kur();
  try {
    const a = tarayici();
    const sef = { kisi: 'K-EYILDIRIM', tip: 'strec' };
    const hazir = (await a('/v1/baslangic')).govde.kontrolListeleri.strec.map(({ kod, metin, renk, tur }) => ({ kod, metin, renk, tur }));
    const ekle = await a('/v1/tanimlar/kontrol', { json: { ...sef, liste: [...hazir, { metin: 'Film kesici bıçağı keskin', renk: 'beyaz' }] } });
    const madde = ekle.govde.kontrolListeleri.strec.find((m) => m.metin === 'Film kesici bıçağı keskin');
    const e = await a('/v1/etiket', { json: { ekipman: 'ST-01', renk: 'beyaz', madde: madde.kod, aciklama: 'Bıçak körelmiş', kisi: 'K-O01' } });
    assert.equal(e.durum, 201);
    await a('/v1/tanimlar/kontrol', { json: { ...sef, liste: [...hazir, { ...madde, pasif: true }] } });
    const v = await a('/v1/tanimlar/kontrol/varsayilan', { json: sef });
    assert.equal(v.durum, 200);
    assert.equal(v.govde.kontrolListeleri.strec.find((m) => m.kod === madde.kod)?.pasif, true, 'madde "Kaldırılan maddeler"de kalır');
    assert.equal(v.govde.kontrolListeleri.strec.filter((m) => !m.pasif).length, hazir.length);
    assert.equal((await a(`/v1/etiket/${e.govde.id}`)).govde.maddeMetni, 'Film kesici bıçağı keskin', 'eski etiket madde metnini göstermeye devam eder');
  } finally { await kapat(); }
});

test('Arıza Defteri Tanımlar (17 Aralık 2026): pasif ekipman ve kişi yeni işlemde kullanılmaz; listesi olmayan yeni tipte kontrol açılmaz', async () => {
  const { tarayici, kapat } = await kur({}, { anaSuz: (a) => {
    a.ekipmanlar.find((e) => e.kod === 'FL-02').pasif = true;
    a.kisiler.find((k) => k.kod === 'K-O02').pasif = true;
    a.tipler.transpalet = { ad: 'Transpalet', vardiyalar: [1, 2, 3], bakimGun: 60, idealHiz: 30, birim: 'palet', onek: 'TP' };
    a.ekipmanlar.push({ kod: 'TP-01', ad: 'Transpalet 1', tip: 'transpalet', bolge: 'Mal kabul', tipAd: 'Transpalet' });
    return a;
  } });
  try {
    const a = tarayici();
    const s = (await a('/v1/baslangic')).govde;
    assert.equal(s.kisiler.find((k) => k.kod === 'K-O02').pasif, true, 'pasif bilgisi arayüze gider');
    const liste = (await a('/v1/ekipman')).govde.ekipmanlar;
    assert.equal(liste.some((e) => e.kod === 'FL-02'), false, 'pasif ekipman listede yok');
    assert.ok(liste.some((e) => e.kod === 'TP-01'), 'yeni tipin ekipmanı listede');
    const etiket = await a('/v1/etiket', { json: { ekipman: 'FL-02', renk: 'beyaz', aciklama: 'deneme', kisi: 'K-O01' } });
    assert.equal(etiket.durum, 400);
    assert.equal(etiket.govde.kod, 'pasif');
    const kisi = await a('/v1/etiket', { json: { ekipman: 'FL-01', renk: 'beyaz', aciklama: 'deneme', kisi: 'K-O02' } });
    assert.equal(kisi.durum, 403);
    assert.equal(kisi.govde.kod, 'pasif');
    const k = await a('/v1/kontrol', { json: { ekipman: 'TP-01', kisi: 'K-O01', sonuc: [] } });
    assert.equal(k.durum, 400);
    assert.equal(k.govde.kod, 'liste_yok');
    // Eski kayıt okunur: pasif ekipmanın kartı açılır
    assert.equal((await a('/v1/ekipman/FL-02')).durum, 200);
  } finally { await kapat(); }
});

test('ön test kararı (18 Aralık 2026): atanmış etiketi yalnız şef ya da sorumlu devreder; sorumlusuzu teknisyen yalnız kendine alır; değişiklik izde', async () => {
  const { tarayici, kapat } = await kur();
  try {
    const a = tarayici();
    await a('/v1/baslangic');
    const ac = () => a('/v1/etiket', { json: { yineDeAc: true, ekipman: 'SR-01', renk: 'kirmizi', aciklama: 'klape geç açılıyor', kisi: 'K-O01' } });
    const e = (await ac()).govde;
    const ata = (id, g) => a(`/v1/etiket/${id}/ata`, { json: g });
    assert.equal((await ata(e.id, { kisi: 'K-EYILDIRIM', sorumlu: 'K-SAYDIN' })).durum, 200, 'şef atar');
    // İki adımlı aşma: önce kendine ata, sonra kapat (ön testte 200 + kapatma)
    const al = await ata(e.id, { kisi: 'K-MKAYA', sorumlu: 'K-MKAYA' });
    assert.deepEqual([al.durum, al.govde.kod], [403, 'yetki'], 'başkasının etiketini kendine alamaz');
    assert.match(al.govde.hata, /Serkan Aydın/);
    assert.equal((await ata(e.id, { kisi: 'K-MKAYA', hedefTarih: '2026-12-10' })).durum, 403, 'başkasının işini erteleyemez');
    assert.equal((await ata(e.id, { kisi: 'K-MKAYA', sorumlu: null })).durum, 403, 'başkasının atamasını kaldıramaz');
    assert.equal((await a(`/v1/etiket/${e.id}/kapat`, { json: { kisi: 'K-MKAYA', not: 'ayarlandı' } })).durum, 403);
    // Mevcut sorumlu devreder; şef de değiştirir
    const devir = await ata(e.id, { kisi: 'K-SAYDIN', sorumlu: 'K-MKAYA' });
    assert.equal(devir.durum, 200);
    const sef = await ata(e.id, { kisi: 'K-EYILDIRIM', sorumlu: 'K-BSAHIN' });
    assert.deepEqual(sef.govde.sorumluIzi.map((x) => [x.kisi, x.eski, x.yeni]),
      [['K-EYILDIRIM', null, 'K-SAYDIN'], ['K-SAYDIN', 'K-SAYDIN', 'K-MKAYA'], ['K-EYILDIRIM', 'K-MKAYA', 'K-BSAHIN']], 'her değişiklik eski/yeni ile izde');
    assert.equal(sef.govde.sorumluIzi[1].eskiAd, 'Serkan Aydın');
    // Sorumlusuz etiket: teknisyen başkasına veremez, kendine alır; tek dokunuşla üstlenme de izde
    const s2 = (await ac()).govde;
    const ver = await ata(s2.id, { kisi: 'K-MKAYA', sorumlu: 'K-SAYDIN' });
    assert.deepEqual([ver.durum, ver.govde.kod], [403, 'yetki'], 'sorumlusuz etiketi başkasına vermek şefin işi');
    assert.equal((await ata(s2.id, { kisi: 'K-MKAYA', hedefTarih: '2026-11-26' })).durum, 200, 'sorumlusuz etiketin hedefini teknisyen değiştirir');
    const kendine = await ata(s2.id, { kisi: 'K-MKAYA', sorumlu: 'K-MKAYA' });
    assert.equal(kendine.durum, 200);
    assert.deepEqual(kendine.govde.sorumluIzi.map((x) => [x.kisi, x.eski, x.yeni]), [['K-MKAYA', null, 'K-MKAYA']]);
    const s3 = (await ac()).govde;
    const ustlen = await a(`/v1/etiket/${s3.id}/asama`, { json: { kisi: 'K-SAYDIN', eylem: 'basla' } });
    assert.deepEqual(ustlen.govde.sorumluIzi.map((x) => [x.kisi, x.eski, x.yeni]), [['K-SAYDIN', null, 'K-SAYDIN']], 'üstlenme de izde');
  } finally { await kapat(); }
});

test('ön test kararı (18 Aralık 2026): özetin kişi kırılımı (hızlı kontrol kişileri, sorumlu yükü, gecikme kimde) yalnız şefe', async () => {
  const { tarayici, kapat } = await kur();
  try {
    const a = tarayici();
    await a('/v1/baslangic');
    const kim = (kod) => (kod ? { headers: { 'x-nabiz-kisi': kod } } : {});
    for (const kod of [null, 'K-O01', 'K-MKAYA', 'K-YOK']) {
      const o = (await a('/v1/ozet', kim(kod))).govde;
      assert.equal(o.kisiOlcu, false, String(kod));
      assert.ok(!('sorumluYuku' in o) && !('kisiler' in o.hizliKontrol), `${kod}: kişi kırılımı yok`);
      assert.ok(o.acik.geciken >= 1 && o.gecikenler.length >= 1, 'etiket listeleri herkese açık');
      const so = (await a('/v1/sabah-ozeti', kim(kod))).govde;
      assert.doesNotMatch(so.metin, /Gecikme kimde/);
    }
    const s = (await a('/v1/ozet', kim('K-EYILDIRIM'))).govde;
    assert.equal(s.kisiOlcu, true);
    assert.ok(Array.isArray(s.sorumluYuku) && s.sorumluYuku.length >= 1 && Array.isArray(s.hizliKontrol.kisiler));
    assert.match((await a('/v1/sabah-ozeti', kim('K-EYILDIRIM'))).govde.metin, /Gecikme kimde/);
    // MCP'de kimlik yok: kişi kırılımı verilmez
    const rpc = await a('/mcp', { json: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'tpm_ozeti', arguments: {} } }, headers: { accept: 'application/json, text/event-stream', authorization: `Bearer ${MCP}` } });
    const m = JSON.parse(rpc.govde.result.content[0].text);
    assert.ok(!('sorumluYuku' in m) && !('kisiler' in m.hizliKontrol), 'MCP özetinde kişi kırılımı yok');
  } finally { await kapat(); }
  // Kişi girişinde kimlik oturumdan gelir; başlıkla şef taklidi işe yaramaz
  const k = await kur({ MOD: 'kurum', GIRIS: 'kisi', SITE_SIFRESI: '' });
  try {
    pinTanimla(k.store, 'K-O01', '135790');
    pinTanimla(k.store, 'K-EYILDIRIM', '246801');
    const op = k.tarayici();
    await op('/v1/giris', { json: { kisi: 'K-O01', pin: '135790' } });
    const o = (await op('/v1/ozet', { headers: { 'x-nabiz-kisi': 'K-EYILDIRIM' } })).govde;
    assert.equal(o.kisiOlcu, false, 'operatör oturumu başlıkla şef olamaz');
    assert.ok(!('sorumluYuku' in o));
    const sf = k.tarayici();
    await sf('/v1/giris', { json: { kisi: 'K-EYILDIRIM', pin: '246801' } });
    assert.equal((await sf('/v1/ozet')).govde.kisiOlcu, true, 'şef oturumu kişi kırılımını görür');
  } finally { await k.kapat(); }
});

test('kullanıcı kararı (18 Aralık 2026): ortak girişli kurumda kişi kırılımı yalnız şefin kendi PIN\'iyle; başlıkla şef taklidi kırılımsız (sefPin), demoda seçim serbest', async () => {
  // Demo: kişi seçerek görüntüleme serbest (vitrin)
  const d = await kur();
  try {
    const a = d.tarayici();
    await a('/v1/baslangic');
    const o = await a('/v1/ozet', { headers: { 'x-nabiz-kisi': 'K-EYILDIRIM' } });
    assert.equal(o.durum, 200);
    assert.equal(o.govde.kisiOlcu, true, 'demoda seçimle şef görünümü');
    assert.equal((await a('/v1/sabah-ozeti', { headers: { 'x-nabiz-kisi': 'K-EYILDIRIM' } })).govde.kisiOlcu, true);
    assert.equal((await a('/v1/sef-pin', { json: { kisi: 'K-EYILDIRIM', pin: '246801' } })).durum, 404, 'demoda PIN adımı yok');
  } finally { await d.kapat(); }
  // Kurum, ortak giriş (GIRIS=site): telefonda seçilen kimlik tek başına yetmez
  const k = await kur({ MOD: 'kurum', GIRIS: 'site' }, { anaSuz: (v) => { v.kisiler.push({ kod: 'K-DKARACA', ad: 'Deniz Karaca', rol: 'sef', vardiya: 2, uzmanlik: {} }); return v; } });   // ikinci mühendislik yöneticisi: başka şef kodu denemesi
  try {
    pinTanimla(k.store, 'K-EYILDIRIM', '246801');
    pinTanimla(k.store, 'K-O01', '135790');
    const t = k.tarayici();
    assert.equal((await t('/v1/giris', { json: { sifre: SIFRE } })).durum, 200);
    const sef = { headers: { 'x-nabiz-kisi': 'K-EYILDIRIM' } };
    // PIN'siz şef 403 değil kırılımsız 200 ve sefPin:true alır (ekran PIN kutusunu gösterir; konsola 403 düşmez, 24 Aralık 2026)
    const pinsiz = async (yol, ayar = sef) => {
      const r = await t(yol, ayar);
      assert.equal(r.durum, 200, `${yol}: PIN'siz şef okuması reddedilmez`);
      assert.equal(r.govde.sefPin, true, `${yol}: PIN kutusu istenir`);
      assert.equal(r.govde.kisiOlcu, false, `${yol}: başlıkla şef taklidi kırılım açmaz`);
      assert.ok(!('sorumluYuku' in r.govde) && !('kisiler' in (r.govde.hizliKontrol ?? {})), 'kırılım sızmaz');
    };
    for (const yol of ['/v1/ozet', '/v1/sabah-ozeti']) await pinsiz(yol);
    const anonim = (await t('/v1/ozet')).govde;
    assert.equal(anonim.kisiOlcu, false, 'başlıksız özet açık, kırılımsız');
    assert.ok(!('sorumluYuku' in anonim) && !('kisiler' in anonim.hizliKontrol));
    assert.equal((await t('/v1/ozet', { headers: { 'x-nabiz-kisi': 'K-O01' } })).durum, 200, 'şef olmayan kişi kırılımsız 200');
    // Yanlış PIN, şef olmayanın PIN'i, başka şefin koduyla PIN
    assert.equal((await t('/v1/sef-pin', { json: { kisi: 'K-EYILDIRIM', pin: '000000' } })).durum, 401);
    assert.equal((await t('/v1/sef-pin', { json: { kisi: 'K-O01', pin: '135790' } })).durum, 403, 'operatör kendi PIN\'iyle şef olamaz');
    await pinsiz('/v1/ozet');   // başarısız denemeler kırılımı açmaz
    // Girişsiz (site oturumu olmadan) PIN adımı yok
    assert.equal((await k.tarayici()('/v1/sef-pin', { json: { kisi: 'K-EYILDIRIM', pin: '246801' } })).durum, 401);
    // Şef kendi PIN'iyle
    const dogru = await t('/v1/sef-pin', { json: { kisi: 'K-EYILDIRIM', pin: '246801' } });
    assert.equal(dogru.durum, 200);
    assert.ok(dogru.govde.bitis > 0);
    const o = await t('/v1/ozet', sef);
    assert.equal(o.durum, 200);
    assert.equal(o.govde.kisiOlcu, true);
    assert.ok(Array.isArray(o.govde.sorumluYuku) && Array.isArray(o.govde.hizliKontrol.kisiler));
    const so = await t('/v1/sabah-ozeti', sef);
    assert.equal(so.durum, 200);
    assert.equal(so.govde.kisiOlcu, true);
    // Aynı telefonda başka kişi seçilince şef doğrulaması o kişiye geçmez; başka şef kodu da açmaz
    assert.equal((await t('/v1/ozet', { headers: { 'x-nabiz-kisi': 'K-O01' } })).govde.kisiOlcu, false);
    await pinsiz('/v1/ozet', { headers: { 'x-nabiz-kisi': 'K-DKARACA' } });
    // Şef doğrulama çerezi site oturumu yerine kullanılamaz
    const sefCerez = dogru.cerez.get('nabiz_sef');
    assert.ok(sefCerez, 'şef çerezi yazıldı');
    assert.equal((await k.tarayici()('/v1/ozet', { headers: { cookie: `nabiz_oturum=${sefCerez}` } })).durum, 401, 'şef çerezi site girişi yerine geçmez');
    assert.equal((await k.tarayici()('/v1/ozet', { headers: { cookie: `nabiz_sef=${sefCerez}`, 'x-nabiz-kisi': 'K-EYILDIRIM' } })).durum, 401, 'site oturumu olmadan şef çerezi yetmez');
    // Kapatma: şef doğrulaması biter
    assert.equal((await t('/v1/sef-pin', { json: { cikis: true } })).durum, 200);
    await pinsiz('/v1/ozet');
    // İz: şef doğrulaması işlem izine yazılır
    assert.ok(k.store.izListe(50).some((x) => x.islem === 'sef_pin' && x.kaydeden === 'K-EYILDIRIM'));
  } finally { await k.kapat(); }
});

test('ön test kararı (18 Aralık 2026): vardiya başından ≤15 dk önce başlayan devir kontrolü kişinin sonraki vardiyasına yazılır (saat oynatılarak)', async () => {
  const saat = { an: anMs('2026-11-24', 7, 50) };
  const { tarayici, kapat } = await kur({}, { saat });
  try {
    const a = tarayici();
    await a('/v1/baslangic');
    const liste = (await a('/v1/ekipman/FL-04')).govde.kontrolListesi.map((m) => ({ madde: m.kod, durum: 'ok' }));
    const kontrol = (ekipman, kisi, bas) => a('/v1/kontrol', { json: { ekipman, kisi, sonuc: liste, istemciId: `devir-${ekipman}-${kisi}`, baslangicMs: bas, bitisMs: saat.an } });
    // 07:47: 1. vardiya operatörü (K-O01) erken gelip devir kontrolüne başladı → 1. vardiya
    const erken = await kontrol('FL-04', 'K-O01', anMs('2026-11-24', 7, 47));
    assert.equal(erken.durum, 201);
    assert.deepEqual([erken.govde.kontrol.gun, erken.govde.kontrol.vardiya], ['2026-11-24', 1]);
    // Aynı saatte 3. vardiya operatörünün (K-O11) son turu kendi vardiyasında kalır
    const gece = await kontrol('FL-05', 'K-O11', anMs('2026-11-24', 7, 47));
    assert.equal(gece.govde.kontrol.vardiya, 3);
    // 15 dakikadan erken başlayan (07:40) kontrol önceki vardiyada kalır
    saat.an = anMs('2026-11-24', 7, 44);
    const cokErken = await kontrol('FL-06', 'K-O02', anMs('2026-11-24', 7, 40));
    assert.equal(cokErken.govde.kontrol.vardiya, 3);
    // Saat 08:05: liste FL-04'ü 1. vardiya için kontrol edilmiş gösterir (eskiden "kontrol yok" görünüyordu)
    saat.an = anMs('2026-11-24', 8, 5);
    const kart = (await a('/v1/ekipman/FL-04')).govde;
    assert.equal(kart.buVardiya?.id, erken.govde.kontrol.id);
    assert.equal((await a('/v1/ekipman/FL-05')).govde.buVardiya, null, 'gece operatörünün kontrolü 1. vardiyayı karşılamaz');
    // Gün dönümü: 2. vardiya → 3. vardiya (23:50, ertesi günün 3. vardiyası)
    saat.an = anMs('2026-11-24', 23, 52);
    const gd = await kontrol('FL-07', 'K-O11', anMs('2026-11-24', 23, 50));
    assert.deepEqual([gd.govde.kontrol.gun, gd.govde.kontrol.vardiya], ['2026-11-25', 3]);
  } finally { await kapat(); }
});

test('Arıza Defteri ayrılış tarihi (18 Aralık 2026): ayrılan kişi seçimde düşer, yeni işlem açamaz; ayrılış günü çalışır; kişisi ayrılan gönderimi şef yeni kişiyle yeniden kuyruğa alır', async () => {
  const anaSuz = (a) => { a.kisiler.find((k) => k.kod === 'K-O02').ayrilis = '2026-11-23'; a.kisiler.find((k) => k.kod === 'K-O03').ayrilis = '2026-11-24'; return a; };
  const { tarayici, store, kapat } = await kur({}, { anaSuz });
  try {
    const a = tarayici();
    const s = (await a('/v1/baslangic')).govde;
    assert.equal(s.kisiler.find((k) => k.kod === 'K-O02').pasif, true, 'ayrılış günü geçmiş: seçimde düşer');
    assert.ok(!s.kisiler.find((k) => k.kod === 'K-O03').pasif, 'ayrılış günü: hâlâ çalışır');
    const beyaz = (kisi) => a('/v1/etiket', { json: { yineDeAc: true, ekipman: 'FL-01', renk: 'beyaz', aciklama: 'soket', kisi } });
    assert.equal((await beyaz('K-O02')).durum, 403);
    assert.equal((await beyaz('K-O03')).durum, 201);
    // Kurum alanı (site şifresi): Arıza Defteri'nden kişi ayrıldı 400'ü gelmiş bir gönderim
    const k = tarayici();
    await k('/v1/giris', { json: { sifre: SIFRE } });
    const e = await k('/v1/etiket', { json: { yineDeAc: true, ekipman: 'RT-03', renk: 'kirmizi', aciklama: 'yağ', kisi: 'K-O01' } });
    const gid = store.gidenEkle('ana', { etiket: e.govde.id, hedef: 'ariza_bildir', govde: { ekipman: 'RT-03', bildiren: 'K-O01' }, durum: 'bekliyor' }, SIMDI);
    store.gidenSonuc(gid, { durum: 'hata', hata: 'Arıza Defteri 400: ayrıldı', sonuc: { kisiGerekli: 'bildiren', kisi: 'K-O01' } }, SIMDI);
    const d = (await k(`/v1/etiket/${e.govde.id}`)).govde.gonderimler.find((x) => x.id === gid);
    assert.deepEqual([d.durum, d.sonuc.kisiGerekli], ['hata', 'bildiren'], 'kayıt silinmedi, kişi bekliyor');
    const yol = `/v1/gonderim/${gid}/kisi`;
    assert.equal((await k(yol, { json: { kisi: 'K-MKAYA', yeni: 'K-O04' } })).durum, 403, 'yalnız şef');
    assert.equal((await k(yol, { json: { kisi: 'K-EYILDIRIM', yeni: 'K-O02' } })).durum, 400, 'ayrılan kişi seçilemez');
    const y = await k(yol, { json: { kisi: 'K-EYILDIRIM', yeni: 'K-O04' } });
    assert.equal(y.durum, 200);
    const g2 = store.gidenBul('ana', gid);
    assert.deepEqual([g2.durum, g2.govde.bildiren, g2.govde.ekipman], ['bekliyor', 'K-O04', 'RT-03']);
    assert.equal((await k(yol, { json: { kisi: 'K-EYILDIRIM', yeni: 'K-O05' } })).durum, 409, 'artık kişi beklemiyor');
    assert.equal((await a(yol, { json: { kisi: 'K-EYILDIRIM', yeni: 'K-O05' } })).durum, 404, 'ziyaretçi kurumun gönderimini göremez');
  } finally { await kapat(); }
  // Kişi girişinde ayrılan kişi PIN'iyle giremez
  const k2 = await kur({ MOD: 'kurum', GIRIS: 'kisi', SITE_SIFRESI: '' }, { anaSuz });
  try {
    pinTanimla(k2.store, 'K-O02', '135790');
    assert.equal((await k2.tarayici()('/v1/giris', { json: { kisi: 'K-O02', pin: '135790' } })).durum, 403);
  } finally { await k2.kapat(); }
});

test('MCP turu 4c: etiketleri_listele bağlamı doldurmaz, kesildiğini söyler (288 etiketli alanda 235 bin karakter dönüyordu)', async () => {
  const { tarayici, store, kapat } = await kur();
  try {
    const anaVeri = JSON.parse((await import('node:fs')).readFileSync(join(kok, 'veri', 'ana-veriler.json'), 'utf8'));
    const o = ornekGecmis(anaVeri, SIMDI);
    const et = [];
    for (let k = 0; k < 4; k++) for (const e of o.etiketler) et.push({ ...e, id: 'E-' + (k * 1000 + et.length).toString(16).padStart(12, '0') });
    store.ornekYukle('ana', { kontroller: o.kontroller, etiketler: et });
    const a = tarayici();
    const rpc = (args) => a('/mcp', { json: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'etiketleri_listele', arguments: args } }, headers: { accept: 'application/json, text/event-stream', authorization: `Bearer ${MCP}` } });
    const v = await rpc({});
    const metin = v.govde.result.content[0].text;
    const r = JSON.parse(metin);
    assert.equal(r.etiketler.length, 20);
    assert.equal(r.kesildi, true);
    assert.ok(metin.length < 30000, `varsayılan yanıt ${metin.length} karakter`);
    const l = JSON.parse((await rpc({ limit: 100 })).govde.result.content[0].text);
    assert.equal(l.etiketler.length, 100);
    assert.equal((await rpc({ limit: 500 })).govde.result.isError, true, 'üst sınır aşılınca hata');
  } finally { await kapat(); }
});

test('İngilizce demoda kişi adları İngilizcedir; Türkçe istekte ad değişmez', async () => {
  const { tarayici, kapat } = await kur();
  try {
    const a = tarayici(), TR = /Ali Yılmaz|Murat Kaya/, EN = /Chris Taylor|Daniel Hughes/;
    const tr = JSON.stringify((await a('/v1/baslangic')).govde), en = JSON.stringify((await a('/v1/baslangic', { headers: { 'x-dil': 'en' } })).govde);
    assert.match(tr, TR); assert.doesNotMatch(tr, EN);
    assert.match(en, EN); assert.doesNotMatch(en, TR);
  } finally { await kapat(); }
});
