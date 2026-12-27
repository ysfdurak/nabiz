// Gece yük testi (17 Aralık 2026): kurum alanı büyüyünce ekipman kartı bütün etiketleri ve sorunlu kontrolleri birkaç kez
// okuyordu (1000 kişide p95 10 sn). Hızlı sorgular tam okumayla aynı sonucu vermeli, kart dolu alanda da çabuk açılmalı.
import { oranOlc } from './olcum.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../server/store.js';
import { servisOlustur } from '../server/servis.js';
import { EMNIYET_IZLEME_GUN, etiketsizSorunlar, vardiyaBul } from '../src/cekirdek/kurallar.js';
import { listeBul } from '../src/cekirdek/kontrol-listeleri.js';
import ana from '../veri/ana-veriler.json' with { type: 'json' };

const AN = Date.parse('2026-12-17T10:00:00Z');
const rastgele = (tohum) => () => { tohum = (tohum * 1103515245 + 12345) & 0x7fffffff; return tohum / 0x7fffffff; };
const kisiBul = (kod) => ana.kisiler.find((k) => k.kod === kod);

function doldur(store, r, { kontrol, etiket, nokOrani }) {
  const sec = (l) => l[Math.floor(r() * l.length)];
  const an = () => AN - Math.floor(r() ** 2 * 9 * 86400e3); // 9 gün: 7 günlük izlemenin iki yanı da
  for (let i = 0; i < kontrol; i++) {
    const e = sec(ana.ekipmanlar), bitis = an(), v = vardiyaBul(bitis);
    store.kontrolEkle('ana', { ekipman: e.kod, kisi: sec(ana.kisiler).kod, gun: v.gun, vardiya: v.no, baslangic: bitis - 60_000, bitis,
      sonuc: listeBul(e.tip).map((m) => ({ madde: m.kod, durum: r() < nokOrani ? 'nok' : 'ok' })) });
  }
  const kontroller = store.kontroller('ana');
  for (let i = 0; i < etiket; i++) {
    const e = sec(ana.ekipmanlar), olusturma = an(), kapali = r() < 0.5, k = kontroller.filter((x) => x.ekipman === e.kod)[Math.floor(r() * 20)];
    store.etiketEkle('ana', { ekipman: e.kod, renk: sec(['kirmizi', 'beyaz']), madde: r() < 0.6 ? sec(listeBul(e.tip)).kod : null, aciklama: `Sorun ${i}`, kisi: 'K-O01', olusturma,
      durus: r() < 0.02, durum: kapali ? 'kapali' : 'acik', kapanis: kapali ? olusturma + Math.floor(r() * 86400e3) : null, kontrol: r() < 0.5 ? k?.id : null, hedef: '2026-12-16' });
  }
  for (const e of ana.ekipmanlar) if (r() < 0.2) store.durusEkle('ana', { ekipman: e.kod, tur: 'X', kayip: 'ariza', kisi: 'K-O01', baslangic: AN - 3600e3, bitis: null, olusturma: AN });
}
const kur = () => {
  const store = openStore(join(mkdtempSync(join(tmpdir(), 'nabiz-olcek-')), 'n.db'));
  return { store, servis: servisOlustur({ store, ana: () => ana, ariza: { acik: false }, simdi: () => AN }) };
};

test('liste ve kart, tam okumayla yapılan hesapla aynı (200 rastgele alan)', async () => {
  let sorunlu = 0;
  for (let tohum = 1; tohum <= 200; tohum++) {
    const r = rastgele(tohum), { store, servis } = kur();
    doldur(store, r, { kontrol: 60 + Math.floor(r() * 120), etiket: Math.floor(r() * 60), nokOrani: 0.12 });
    const kontroller = store.kontroller('ana', { bas: AN - EMNIYET_IZLEME_GUN * 86400e3 });
    const etiketler = store.etiketler('ana', { limit: 2000 }), suren = store.duruslar('ana', { acik: true });
    const liste = servis.ekipmanlar('ana').ekipmanlar;
    for (const e of liste) {
      const beklenen = etiketsizSorunlar({ kontroller: kontroller.filter((k) => k.ekipman === e.kod), liste: listeBul(e.tip), kisiBul, simdi: AN,
        etiketler: etiketler.filter((x) => x.ekipman === e.kod && (x.durum === 'acik' || x.olusturma >= AN - EMNIYET_IZLEME_GUN * 86400e3)) });
      const ad = `tohum ${tohum} ${e.kod}`;
      assert.deepEqual(e.etiketsiz.map((x) => [x.madde, x.kontrol, x.emniyet]), beklenen.map((x) => [x.madde, x.kontrol, x.emniyet]), ad);
      const acik = etiketler.filter((x) => x.ekipman === e.kod && x.durum === 'acik');
      const neden = [acik.some((x) => x.durus) && 'etiket', suren.some((d) => d.ekipman === e.kod) && 'durus', beklenen.some((x) => x.emniyet) && 'emniyet'].filter(Boolean);
      assert.deepEqual(e.duruyor ?? [], neden, ad);
      assert.equal(e.acikEtiket.kirmizi + e.acikEtiket.beyaz, acik.length, ad);
      sorunlu += beklenen.length;
    }
    const kod = liste.find((e) => e.etiketsiz.length)?.kod;
    if (kod) { const k = await servis.ekipmanKarti('ana', kod), l = liste.find((e) => e.kod === kod); assert.deepEqual([k.etiketsiz, k.duruyor], [l.etiketsiz, l.duruyor]); }
    store.close();
  }
  assert.ok(sorunlu > 500, `sınama boş geçmesin: ${sorunlu}`);
});

test('çakışan duruş: süren ve bitmiş kayıtla, sınırda çakışma yok', () => {
  const { store } = kur();
  const id = store.durusEkle('ana', { ekipman: 'KV-02', tur: 'X', kayip: 'ariza', kisi: 'K-O01', baslangic: 1000, bitis: 2000, olusturma: AN });
  assert.equal(store.cakisanDurus('ana', 'KV-02', 1500, 2500)?.id, id);
  assert.equal(store.cakisanDurus('ana', 'KV-02', 500, null)?.id, id);
  assert.equal(store.cakisanDurus('ana', 'KV-02', 2000, 3000), null);
  assert.equal(store.cakisanDurus('ana', 'KV-02', 500, 1000), null);
  assert.equal(store.cakisanDurus('ana', 'KV-01', 1500, 2500), null);
  store.close();
});

// Sınırlar iki ortamda da tutmalı (27 Aralık 2026): bugünkü oranlar Node.js 26 CI'da 0,49 ve 4,0, Node.js 22 yüklü makinede en çok 0,93 ve 7,3;
// üç katı ikisinde de sınırı aşar (tests/olcum.mjs)
const KART = 1.35, LISTE = 10.5;
test('dolu kurum alanında (4.000 kontrol, 3.000 etiket) kart ve liste çabuk açılır', async (t) => {
  const { store, servis } = kur();
  doldur(store, rastgele(7), { kontrol: 4000, etiket: 3000, nokOrani: 0.02 });
  // YAVASLAT: testin kendini sınamak için (ör. YAVASLAT=3 ya da BEKLET=200): 3 kat yavaş kod ve 200 ms bekleme kırmızı olmalı
  const zor = (f) => async (i) => { for (let k = 0; k < (Number(process.env.YAVASLAT) || 1); k++) await f(i); if (process.env.BEKLET) await new Promise((r) => setTimeout(r, Number(process.env.BEKLET))); };
  const kart = await oranOlc(zor((i) => servis.ekipmanKarti('ana', ana.ekipmanlar[i % ana.ekipmanlar.length].kod)), { tekrar: 19 }), liste = await oranOlc(zor(() => servis.ekipmanlar('ana')), { tekrar: 9 });
  t.diagnostic(`kart ${kart.oran.toFixed(2)} (${kart.ms.toFixed(1)} ms), liste ${liste.oran.toFixed(2)} (${liste.ms.toFixed(1)} ms), referans ${kart.referansMs.toFixed(1)} ms`);
  assert.ok(kart.oran < KART, `kart: referans işin ${kart.oran.toFixed(2)} katı, sınır ${KART}`);
  assert.ok(liste.oran < LISTE, `liste: referans işin ${liste.oran.toFixed(2)} katı, sınır ${LISTE}`);
  store.close();
});
