// Ek karar (19 Aralık 2026, uygulama sonrası; Yusuf): ortak şifreyle giriş kipinde (MOD=kurum, GIRIS=site) HER onay ve ret
// şef PIN'i ister. Eskiden yalnız gövdedeki kişi şefse PIN soruluyordu: şef olmayan biri telefonda kendini etiketi açan kişi
// seçip onay verebiliyordu. Aynı açığın tek adımlı yolu da kapandı: ortak girişte "açan kişi kapattı" diye onaysız kapanış
// yok (şef dışında herkesin kapatması onaya düşer), şefin kapatması PIN ister. Demo ve GIRIS=kisi değişmez.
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

async function kur(ek = {}) {
  const config = loadConfig({ MOD: 'demo', DATA_DIR: mkdtempSync(join(tmpdir(), 'nabiz-k19-')), APP_URL: 'https://nabiz.ornek.test/', ...ek });
  assert.deepEqual(config.errors, []);
  const store = openStore(join(config.dataDir, 'n.db'));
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


async function siteKur() {
  const k = await kur({ MOD: 'kurum', GIRIS: 'site', SITE_SIFRESI: SIFRE });
  pinTanimla(k.store, 'K-EYILDIRIM', '246801');
  const a = k.tarayici();
  assert.equal((await a('/v1/giris', { json: { sifre: SIFRE } })).durum, 200);
  const etiket = async (ekipman) => {
    const e = await a('/v1/etiket', { json: { yineDeAc: true, ekipman, renk: 'kirmizi', aciklama: `${ekipman} hortum sızıyor`, kisi: 'K-O01' } });
    assert.equal(e.durum, 201, JSON.stringify(e.govde));
    return e.govde.id;
  };
  const onayaGonder = async (id) => {
    assert.equal((await a(`/v1/etiket/${id}/ata`, { json: { kisi: 'K-MKAYA', sorumlu: 'K-MKAYA' } })).durum, 200);
    assert.equal((await a(`/v1/etiket/${id}/kapat`, { json: { kisi: 'K-MKAYA', not: 'hortum değişti' } })).durum, 200);
    assert.equal((await a(`/v1/etiket/${id}`)).govde.asama, 'onay');
  };
  return { ...k, a, etiket, onayaGonder };
}

test('ortak girişte açan kişiyi seçmek onay ve ret için yetmez: şef PIN\'i ister (iki adım: teknisyen kapatır, açanı seçip onaylar)', async () => {
  const s = await siteKur();
  try {
    const id = await s.etiket('FL-01');
    await s.onayaGonder(id);
    const onay = await s.a(`/v1/etiket/${id}/asama`, { json: { kisi: 'K-O01', eylem: 'onayla' } });
    assert.equal(onay.durum, 403, 'eskiden 200: telefonda açan kişi seçilince onay geçiyordu');
    assert.equal(onay.govde.kod, 'sef_pin');
    assert.match(onay.govde.hata, /mühendislik yöneticisi/);
    const ret = await s.a(`/v1/etiket/${id}/asama`, { json: { kisi: 'K-O01', eylem: 'reddet', neden: 'hâlâ damlıyor' } });
    assert.equal(ret.durum, 403);
    assert.equal(ret.govde.kod, 'sef_pin');
    assert.equal((await s.a(`/v1/etiket/${id}`)).govde.asama, 'onay', 'etiket onayda bekliyor');
    // Şef PIN'ini girdikten sonra bile seçili kişi şef olmalı: doğrulama açıkken operatör adına onay da yok
    assert.equal((await s.a('/v1/sef-pin', { json: { kisi: 'K-EYILDIRIM', pin: '246801' } })).durum, 200);
    assert.equal((await s.a(`/v1/etiket/${id}/asama`, { json: { kisi: 'K-O01', eylem: 'onayla' } })).govde.kod, 'sef_pin');
    const sef = await s.a(`/v1/etiket/${id}/asama`, { json: { kisi: 'K-EYILDIRIM', eylem: 'reddet', neden: 'hâlâ damlıyor' } });
    assert.equal(sef.durum, 200, JSON.stringify(sef.govde));
    assert.equal(sef.govde.asama, 'mudahale', 'ret etiketi müdahaleye geri açar');
    // İz: ret şefin adıyla
    assert.ok(s.store.izListe(50).some((x) => x.kaydeden === 'K-EYILDIRIM' && String(x.islem).includes('/asama')), JSON.stringify(s.store.izListe(5)));
  } finally { await s.kapat(); }
});

test('ortak girişte aşma yolu: açan kişi seçilip kapatınca etiket onaysız kapanmaz; şef seçilip PIN\'siz kapatılamaz', async () => {
  const s = await siteKur();
  try {
    // Beyaz etiketi açan operatör kendisi kapatabilir; ortak girişte bu kapanış onaya düşer (eskiden doğrudan "kapali")
    const b = await s.a('/v1/etiket', { json: { yineDeAc: true, ekipman: 'FL-02', renk: 'beyaz', aciklama: 'ayna kirli', kisi: 'K-O01' } });
    assert.equal(b.durum, 201);
    const kendi = await s.a(`/v1/etiket/${b.govde.id}/kapat`, { json: { kisi: 'K-O01', not: 'silindi' } });
    assert.equal(kendi.durum, 200, JSON.stringify(kendi.govde));
    assert.equal(kendi.govde.asama, 'onay', 'eskiden kapali');
    // Şef seçili ama PIN girilmemiş: kapatma 403 (eskiden 200 ve doğrudan kapali)
    const id = await s.etiket('FL-03');
    const sefPinsiz = await s.a(`/v1/etiket/${id}/kapat`, { json: { kisi: 'K-EYILDIRIM', not: 'kontrol ettim' } });
    assert.equal(sefPinsiz.durum, 403);
    assert.equal(sefPinsiz.govde.kod, 'sef_pin');
    assert.equal((await s.a(`/v1/etiket/${id}`)).govde.durum, 'acik');
    // PIN'li şef kapatır (onaysız) ve onaydaki beyaz etiketi onaylar
    assert.equal((await s.a('/v1/sef-pin', { json: { kisi: 'K-EYILDIRIM', pin: '246801' } })).durum, 200);
    assert.equal((await s.a(`/v1/etiket/${id}/kapat`, { json: { kisi: 'K-EYILDIRIM', not: 'kontrol ettim' } })).govde.asama, 'kapali');
    assert.equal((await s.a(`/v1/etiket/${b.govde.id}/asama`, { json: { kisi: 'K-EYILDIRIM', eylem: 'onayla' } })).govde.asama, 'kapali');
    // Doğrulama başka telefonda geçmez (çerez bu tarayıcıda)
    const id2 = await s.etiket('FL-04');
    await s.onayaGonder(id2);
    const baska = s.tarayici();
    assert.equal((await baska('/v1/giris', { json: { sifre: SIFRE } })).durum, 200);
    assert.equal((await baska(`/v1/etiket/${id2}/asama`, { json: { kisi: 'K-EYILDIRIM', eylem: 'onayla' } })).govde.kod, 'sef_pin');
  } finally { await s.kapat(); }
});

test('GIRIS=kisi ve demo değişmez: açan kişi kendi oturumuyla onaylar; kendi kapatması doğrudan kapanır', async () => {
  const k = await kur({ MOD: 'kurum', GIRIS: 'kisi' });
  try {
    for (const [kod, pin] of [['K-O01', '135790'], ['K-MKAYA', '246802']]) pinTanimla(k.store, kod, pin);
    const op = k.tarayici(), tek = k.tarayici();
    assert.equal((await op('/v1/giris', { json: { kisi: 'K-O01', pin: '135790' } })).durum, 200);
    assert.equal((await tek('/v1/giris', { json: { kisi: 'K-MKAYA', pin: '246802' } })).durum, 200);
    const e = await op('/v1/etiket', { json: { yineDeAc: true, ekipman: 'FL-01', renk: 'kirmizi', aciklama: 'hortum sızıyor' } });
    assert.equal((await tek(`/v1/etiket/${e.govde.id}/ata`, { json: { sorumlu: 'K-MKAYA' } })).durum, 200);
    assert.equal((await tek(`/v1/etiket/${e.govde.id}/kapat`, { json: { not: 'hortum değişti' } })).govde.asama, 'onay');
    assert.equal((await op(`/v1/etiket/${e.govde.id}/asama`, { json: { eylem: 'onayla' } })).govde.asama, 'kapali', 'açan kişi kendi oturumuyla onaylar');
    const b = await op('/v1/etiket', { json: { yineDeAc: true, ekipman: 'FL-02', renk: 'beyaz', aciklama: 'ayna kirli' } });
    assert.equal((await op(`/v1/etiket/${b.govde.id}/kapat`, { json: { not: 'silindi' } })).govde.asama, 'kapali');
  } finally { await k.kapat(); }
  const d = await kur();
  try {
    const a = d.tarayici();
    await a('/v1/baslangic');
    const e = await a('/v1/etiket', { json: { yineDeAc: true, ekipman: 'FL-01', renk: 'kirmizi', aciklama: 'hortum', kisi: 'K-O01' } });
    assert.equal((await a(`/v1/etiket/${e.govde.id}/ata`, { json: { kisi: 'K-MKAYA', sorumlu: 'K-MKAYA' } })).durum, 200);
    assert.equal((await a(`/v1/etiket/${e.govde.id}/kapat`, { json: { kisi: 'K-MKAYA', not: 'hortum değişti' } })).durum, 200);
    assert.equal((await a(`/v1/etiket/${e.govde.id}/asama`, { json: { kisi: 'K-O01', eylem: 'onayla' } })).govde.asama, 'kapali', 'demo vitrini: açan kişi onaylar');
  } finally { await d.kapat(); }
});
