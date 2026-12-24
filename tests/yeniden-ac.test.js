// 24 Aralık 2026 denetimi, ikinci tur. Her test düzeltmeden önceki kodda kırmızıydı.
//   NB-07 reddedilen onarım ikinci arıza açıyordu, aradaki duruş kayboluyordu · NB-08 kurum Arıza Defteri'siz hayali
//   ekipmanla açılıyordu · NB-11 üst çubuk, geri bağlantısı ve takvim kodları eldiven için küçüktü
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openStore } from '../server/store.js';
import { servisOlustur } from '../server/servis.js';
import { arizaDefteriIstemcisi, gidenIsleyici } from '../server/entegrasyon.js';
import { anaVeriKaynagi } from '../server/ana-veri.js';
import { anMs } from '../src/cekirdek/zaman.js';

const kok = resolve(import.meta.dirname, '..');
const GOMULU = JSON.parse(readFileSync(join(kok, 'veri', 'ana-veriler.json'), 'utf8'));
const depo = () => openStore(join(mkdtempSync(join(tmpdir(), 'nabiz-ya-')), 't.db'));

/** Arıza Defteri'nin kayıt kurallarını taklit eder. yeniden: 0.8.0'daki /yeniden-ac var mı (yoksa eski sürüm: 404). */
function defter({ yeniden = true } = {}) {
  const k = new Map(), tekrar = new Map(), istekler = [];
  let kapali = false;
  const yanit = (status, veri) => ({ ok: status < 400, status, json: async () => veri });
  const fetchImpl = async (url, o) => {
    const yol = new URL(url).pathname, g = JSON.parse(o.body), anahtar = o.headers['idempotency-key'];
    if (kapali) throw new Error('bağlantı');
    istekler.push([yol.split('/').slice(3).join('/').replace(/G-\d+/, 'G'), g]);
    if (tekrar.has(anahtar)) return tekrar.get(anahtar);
    const m = /^\/v1\/arizalar\/(G-\d+)\/(kapat|yeniden-ac)$/.exec(yol);
    const yap = () => {
      if (!m) { const id = `G-${k.size + 1}`; k.set(id, { id, baslangic: g.baslangic, bitis: null }); return yanit(201, k.get(id)); }
      const x = k.get(m[1]);
      if (m[2] === 'kapat') { if (x.bitis) return yanit(409, { hata: 'kapalı', kod: 'kapali' }); x.bitis = g.bitis; return yanit(200, x); }
      if (!yeniden) return yanit(404, { hata: 'Bulunamadı.' });
      assert.deepEqual(Object.keys(g), ['gerekce'], 'Arıza Defteri tanımadığı alanı reddeder');
      if (!x.bitis) return yanit(409, { hata: 'açık', kod: 'acik' });
      x.bitis = null; x.yeniden = true; return yanit(200, x);
    };
    const r = yap();
    if (r.ok) tekrar.set(anahtar, r);
    return r;
  };
  return { ariza: arizaDefteriIstemcisi({ url: 'http://ad.test', anahtar: 'k', fetchImpl }), k, istekler, kes: (v) => { kapali = v; } };
}

/** Fren etiketi: 20:00 açıldı, 22:00 onarıldı, 06:00 reddedildi, 07:00 yeniden onarıldı. */
function senaryo(d) {
  const store = depo();
  let an = anMs('2026-12-22', 20);
  const servis = servisOlustur({ store, ana: () => GOMULU, ariza: d.ariza, simdi: () => an });
  const isle = () => gidenIsleyici({ store, ariza: d.ariza, simdi: () => an }).isle();
  const id = servis.etiketAc('ana', { ekipman: 'FL-01', renk: 'kirmizi', madde: 'fren', aciklama: 'Fren tutmuyor', kisi: 'K-O01', durus: true, tur: 'FL-FRN' }).id;
  const kapat = (gun, s) => { an = anMs(gun, s); servis.etiketKapat('ana', id, { kisi: 'K-SAYDIN', not: 'balata' }); };
  const reddet = () => { an = anMs('2026-12-23', 6); servis.etiketAsama('ana', id, { kisi: 'K-O01', eylem: 'reddet', neden: 'hâlâ tutmuyor' }); };
  return { store, id, isle, kapat, reddet, saat: (gun, s) => { an = anMs(gun, s); } };
}

test('NB-07: ret aynı arıza kaydını yeniden açar; ikinci kapatma da aynı kayda gider', async () => {
  const d = defter(), s = senaryo(d);
  await s.isle();
  s.kapat('2026-12-22', 22); await s.isle();
  s.reddet(); await s.isle();
  assert.equal(d.k.size, 1, 'ikinci arıza açılmaz');
  assert.deepEqual([d.k.get('G-1').bitis, d.k.get('G-1').yeniden], [null, true]);
  s.kapat('2026-12-23', 7); await s.isle();
  assert.equal(Date.parse(d.k.get('G-1').bitis) - Date.parse(d.k.get('G-1').baslangic), 11 * 3_600_000, 'duruş ilk açılıştan son onarıma');
  assert.ok(s.store.gidenler('ana', s.id).every((g) => g.durum === 'gonderildi'));
});

test('NB-07: eski Arıza Defteri (404) ile yeni kayıt onarımın kapandığı saatten başlar, duruş kaybolmaz', async () => {
  const d = defter({ yeniden: false }), s = senaryo(d);
  await s.isle();
  s.kapat('2026-12-22', 22); await s.isle();
  s.reddet(); await s.isle();
  s.kapat('2026-12-23', 7); await s.isle();
  const sure = (id) => (Date.parse(d.k.get(id).bitis) - Date.parse(d.k.get(id).baslangic)) / 3_600_000;
  assert.deepEqual([...d.k.keys()].map(sure), [2, 9], 'toplam 11 saat; arada boşluk yok');
  assert.equal(s.store.etiketBul('ana', s.id).arizaId, 'G-2');
  assert.ok(!('gerekce' in d.istekler.filter(([y]) => y === '').at(-1)[1]), 'eski sürüm tanımadığı alanı reddeder');
});

test('NB-07: kesintide sıra bozulmaz: bildirim, kapatma, yeniden açma, kapatma', async () => {
  const d = defter(), s = senaryo(d);
  d.kes(true);
  await s.isle();
  s.kapat('2026-12-22', 22); s.reddet(); await s.isle();
  s.kapat('2026-12-23', 7); await s.isle();
  d.kes(false);
  for (const saat of [9, 11, 13, 15, 17]) { s.saat('2026-12-23', saat); await s.isle(); }
  assert.deepEqual(d.istekler.map(([y]) => y), ['', 'G/kapat', 'G/yeniden-ac', 'G/kapat']);
  assert.equal(d.k.size, 1);
  assert.ok(d.k.get('G-1').bitis.includes('07:00'));
});

test('NB-07: kişi beklediği için geç kalan kapatma, yeniden açılmış arızayı kapatmaz', async () => {
  const d = defter(), s = senaryo(d);
  await s.isle();
  s.kapat('2026-12-22', 22);
  const kapatma = s.store.gidenler('ana', s.id).at(-1);
  s.store.gidenSonuc(kapatma.id, { durum: 'hata', sonuc: { kisiGerekli: 'cozen' } }, 0);
  s.reddet(); await s.isle();
  assert.equal(s.store.gidenler('ana', s.id).at(-1).durum, 'gonderildi', 'kayıt zaten açık: istenen durum bu');
  s.store.gidenKisiYenile(kapatma.id, { ...kapatma.govde, cozen: 'K-MKAYA' }, 0);
  await s.isle();
  assert.equal(d.k.get('G-1').bitis, null);
});

test('NB-08: kurum Arıza Defteri adresi olmadan açılmaz ve nedenini söyler', () => {
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { cwd: kok, encoding: 'utf8', timeout: 5000,
    env: { PATH: process.env.PATH, MOD: 'kurum', GIRIS: 'kisi', PORT: '8419', APP_URL: 'https://nabiz.ornek.test/', DATA_DIR: mkdtempSync(join(tmpdir(), 'nabiz-ya-')) } });
  assert.equal(r.status, 1, 'başlamadan durur');
  assert.match(r.stderr, /ARIZA_DEFTERI_URL gerekli/);
});

test('NB-08: Arıza Defteri henüz açılmadıysa kurumda hayali ekipman ve kişi görünmez; açılınca gerçek liste gelir', async () => {
  let acik = false;
  const ariza = { acik: true, anaVeriler: async () => { if (!acik) throw new Error('yok'); return { ...GOMULU, ekipmanlar: GOMULU.ekipmanlar.slice(0, 1) }; } };
  const ana = anaVeriKaynagi({ store: depo(), ariza, kok, kurum: true });
  await ana.yenile();
  assert.deepEqual([ana.al().ekipmanlar.length, ana.al().kisiler.length, ana.okundu()], [0, 0, false]);
  acik = true; await ana.yenile();
  assert.deepEqual([ana.al().ekipmanlar.length, ana.okundu()], [1, true]);
  assert.equal(anaVeriKaynagi({ store: depo(), ariza: { acik: false }, kok }).al().ekipmanlar.length, GOMULU.ekipmanlar.length, 'demo değişmez');
});

test('NB-11: üst çubuk, geri bağlantısı ve takvim kodları en az 48 px', () => {
  const css = readFileSync(join(kok, 'web', 'style.css'), 'utf8');
  for (const sec of ['.kisi-dugme', '.dil-dugmesi', '.geri', '.marka', '.takvim .liste.sade a', '.filtre']) {
    const kural = css.split('\n').find((l) => l.startsWith(`${sec} {`));
    assert.match(kural ?? '', /min-height: 48px/, sec);
  }
});
