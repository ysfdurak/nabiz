// Giden kutusu (Arıza Defteri'ne gönderimler): başarı, geçici hata (yeniden dene), kalıcı hata, sıra.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../server/store.js';
import { DisServisHatasi, gidenIsleyici } from '../server/entegrasyon.js';

const depo = () => openStore(join(mkdtempSync(join(tmpdir(), 'nabiz-')), 't.db'));
const etiket = (s) => s.etiketEkle('ana', { ekipman: 'RT-03', renk: 'kirmizi', aciklama: 'yağ', kisi: 'K-O01', olusturma: 1, durus: true });

test('başarılı gönderim: arıza kimliği etikete yazılır, kapatma açılıştan sonra gider', async () => {
  const s = depo();
  const id = etiket(s);
  const an = 1000;
  const cagrilar = [];
  const ariza = { bildir: async () => { cagrilar.push('bildir'); return { id: 'G-1' }; }, kapat: async (aid) => { cagrilar.push(`kapat:${aid}`); return { id: aid, sure_dk: 5 }; } };
  s.gidenEkle('ana', { etiket: id, hedef: 'ariza_bildir', govde: {} }, an);
  s.gidenEkle('ana', { etiket: id, hedef: 'ariza_kapat', govde: {} }, an);
  await gidenIsleyici({ store: s, ariza, simdi: () => an }).isle();
  assert.deepEqual(cagrilar, ['bildir', 'kapat:G-1']);
  assert.equal(s.etiketBul('ana', id).arizaId, 'G-1');
  assert.ok(s.gidenler('ana', id).every((g) => g.durum === 'gonderildi'));
});

test('geçici hata yeniden denenir; kalıcı hata hemen "hata" olur; ziyaretçi alanı hiç gönderilmez', async () => {
  const s = depo();
  const id = etiket(s);
  const id2 = etiket(s);
  s.etiketBaglanti('ana', id2, { arizaId: 'G-7' });
  let an = 0;
  let deneme = 0;
  const ariza = {
    bildir: async () => { if (++deneme < 3) throw new DisServisHatasi('ulaşılamadı'); return { id: 'G-2' }; },
    kapat: async () => { throw new DisServisHatasi('Arıza Defteri: kayıt zaten kapalı', { kalici: true }); },
  };
  s.gidenEkle('ana', { etiket: id, hedef: 'ariza_bildir', govde: {} }, an);
  s.gidenEkle('ana', { etiket: id2, hedef: 'ariza_kapat', govde: {} }, an);
  const kum = s.kumOlustur('ip', 0);
  const zid = s.etiketEkle(kum, { ekipman: 'FL-01', renk: 'kirmizi', aciklama: 'x', kisi: 'K-O01', olusturma: 1 });
  s.gidenEkle(kum, { etiket: zid, hedef: 'ariza_bildir', govde: {}, durum: 'benzetim' }, an);
  const g = gidenIsleyici({ store: s, ariza, simdi: () => an });
  await g.isle();
  assert.equal(s.gidenler('ana', id)[0].durum, 'bekliyor'); // 1. deneme başarısız, 1 dk sonra
  const k = s.gidenler('ana', id2)[0];
  assert.equal(k.durum, 'hata');
  assert.match(k.son_hata, /zaten kapalı/);
  await g.isle(); // zamanı gelmedi
  assert.equal(deneme, 1);
  an += 61_000; await g.isle();
  an += 5 * 61_000; await g.isle();
  assert.equal(s.gidenler('ana', id)[0].durum, 'gonderildi');
  assert.equal(deneme, 3);
  assert.equal(s.gidenler(kum, zid)[0].durum, 'benzetim');
});

test('GH-012: yanıtı kaybolan gönderim aynı Idempotency-Key ile tekrar gider; gerçek Arıza Defteri çift kayıt açmaz; kuyruk durumu sayılır', async () => {
  // Gerçek Arıza Defteri sunucusu yerine onun tekrar-anahtarı davranışını taklit eden sahte: ilk istek kaydı açar
  // ama yanıt "kaybolur" (zaman aşımı); ikinci istek aynı anahtarla gelince aynı kayıt döner.
  const s = depo();
  const id = etiket(s);
  let an = 0;
  const kayitlar = new Map();
  const anahtarlar = [];
  let kayipYanit = true;
  const ariza = {
    bildir: async (govde, anahtar) => {
      anahtarlar.push(anahtar);
      if (!kayitlar.has(anahtar)) kayitlar.set(anahtar, { id: `G-${kayitlar.size + 1}` });
      if (kayipYanit) { kayipYanit = false; throw new DisServisHatasi("Arıza Defteri'ne ulaşılamadı (zaman aşımı)."); }
      return kayitlar.get(anahtar);
    },
    kapat: async () => ({}),
  };
  s.gidenEkle('ana', { etiket: id, hedef: 'ariza_bildir', govde: { ekipman: 'RT-03' } }, an);
  const g = gidenIsleyici({ store: s, ariza, simdi: () => an });
  await g.isle();
  assert.deepEqual({ ...s.gidenDurumu('ana') }, { bekliyor: 1, hata: 0, enEski: 0 });
  an += 61_000; await g.isle();
  assert.equal(anahtarlar.length, 2);
  assert.equal(anahtarlar[0], anahtarlar[1], 'tekrar aynı anahtarla gider');
  assert.match(anahtarlar[0], /^nabiz-[A-Za-z0-9]{1,10}-\d+$/);
  assert.equal(kayitlar.size, 1, 'tek arıza kaydı');
  assert.equal(s.etiketBul('ana', id).arizaId, 'G-1');
  assert.equal(s.gidenDurumu('ana').bekliyor, 0);
});

test('Arıza Defteri 0.5.0 (18 Aralık 2026): kişi ayrılmış 400 → kayıt silinmez, kişi beklenir; aynı arıza uyarısı saklanır', async () => {
  const { arizaDefteriIstemcisi } = await import('../server/entegrasyon.js');
  const s = depo();
  const id = etiket(s);
  const id2 = etiket(s);
  const yanit = (durum, veri) => ({ ok: durum < 400, status: durum, json: async () => veri });
  const fetchImpl = async (url, o) => {
    const g = JSON.parse(o.body);
    if (g.bildiren === 'K-AYRILAN') return yanit(400, { hata: 'bildiren: Ayşe 2026-11-20 tarihinde ayrıldı', kod: 'ayrildi' });
    return yanit(201, { id: 'G-9', uyari: { kod: 'acik_ariza_var', kayitlar: ['G-3'], mesaj: 'Bu ekipmanda aynı türden açık arıza var: #G-3.' } });
  };
  const ariza = arizaDefteriIstemcisi({ url: 'http://ad.test', anahtar: 'k', fetchImpl });
  s.gidenEkle('ana', { etiket: id, hedef: 'ariza_bildir', govde: { ekipman: 'RT-03', bildiren: 'K-AYRILAN' } }, 0);
  s.gidenEkle('ana', { etiket: id2, hedef: 'ariza_bildir', govde: { ekipman: 'RT-03', bildiren: 'K-O01' } }, 0);
  await gidenIsleyici({ store: s, ariza, simdi: () => 0 }).isle();
  const [g] = s.gidenler('ana', id);
  assert.equal(g.durum, 'hata', 'yeniden denemek işe yaramaz');
  assert.deepEqual(g.sonuc, { kisiGerekli: 'bildiren', kisi: 'K-AYRILAN' }, 'kayıt duruyor ve kişi bekliyor');
  assert.equal(g.govde.ekipman, 'RT-03');
  assert.equal(s.gidenKisiYenile(g.id, { ...g.govde, bildiren: 'K-O02' }, 5), 1);
  assert.deepEqual([s.gidenler('ana', id)[0].durum, s.gidenler('ana', id)[0].govde.bildiren, s.gidenler('ana', id)[0].deneme], ['bekliyor', 'K-O02', 0]);
  const [u] = s.gidenler('ana', id2);
  assert.deepEqual([u.durum, u.sonuc.id, u.sonuc.uyari.kayitlar], ['gonderildi', 'G-9', ['G-3']]);
  assert.ok(!('mesaj' in u.sonuc.uyari), 'karşı servisin metni değil, kayıt numaraları saklanır (ekran kendi dilinde yazar)');
});

test('tur 2 (19 Aralık 2026): Arıza Defteri kaydı başka uygulamayla kapatılmışsa (409 kapali) kapatma "gönderildi, zaten kapalı" olur, hataya düşmez', async () => {
  const { arizaDefteriIstemcisi } = await import('../server/entegrasyon.js');
  const s = depo();
  const id = etiket(s);
  s.etiketBaglanti('ana', id, { arizaId: 'G-20261219-85b5f3c0' });
  const fetchImpl = async () => ({ ok: false, status: 409, json: async () => ({ hata: 'Kayıt zaten kapalı.', kod: 'kapali' }) });
  const ariza = arizaDefteriIstemcisi({ url: 'http://ad.test', anahtar: 'k', fetchImpl });
  s.gidenEkle('ana', { etiket: id, hedef: 'ariza_kapat', govde: { cozen: 'K-MKAYA', islem: 'hortum', bitis: '2026-12-19T02:30:00+03:00' } }, 0);
  await gidenIsleyici({ store: s, ariza, simdi: () => 0 }).isle();
  const [g] = s.gidenler('ana', id);
  assert.equal(g.durum, 'gonderildi');
  assert.deepEqual(g.sonuc, { id: 'G-20261219-85b5f3c0', zatenKapali: true });
  // Başka bir 409 (ör. iptal edilmiş kayıt değil, bilinmeyen) hâlâ hata olur
  const s2 = depo(); const id2 = etiket(s2);
  s2.etiketBaglanti('ana', id2, { arizaId: 'G-20261219-00000000' });
  const baska = arizaDefteriIstemcisi({ url: 'http://ad.test', anahtar: 'k', fetchImpl: async () => ({ ok: false, status: 400, json: async () => ({ hata: 'Bitiş, başlangıçtan önce olamaz.', kod: 'kural' }) }) });
  s2.gidenEkle('ana', { etiket: id2, hedef: 'ariza_kapat', govde: {} }, 0);
  await gidenIsleyici({ store: s2, ariza: baska, simdi: () => 0 }).isle();
  assert.equal(s2.gidenler('ana', id2)[0].durum, 'hata');
});
