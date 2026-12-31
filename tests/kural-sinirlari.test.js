// Kuralların tam sınırı (31 Aralık 2026, bozma testi: tests/bozma.json). Bu kurallar kodda bozulunca bütün takım yeşil
// kalıyordu. Süreler sabitten okunmaz, elle yazılır: sabit değişirse test de fark etsin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { asamaSureleri } from '../src/cekirdek/kurallar.js';
import { anMs } from '../src/cekirdek/zaman.js';
import { openStore } from '../server/store.js';
import { servisOlustur } from '../server/servis.js';
import veri from '../veri/ana-veriler.json' with { type: 'json' };

const AN = anMs('2026-11-24', 10), DK = 60_000, GUN = 86400e3;
const kisi = (rol, n = 0) => veri.kisiler.filter((k) => k.rol === rol)[n].kod;
const OP = kisi('operator'), OP2 = kisi('operator', 1), TK = kisi('teknisyen'), SEF = kisi('sef');
const FL = veri.ekipmanlar.find((e) => e.tip === 'forklift').kod;

function kur({ kum = null, yazabilir = false, ana = veri } = {}) {
  let an = AN;
  const store = openStore(':memory:');
  kum ??= store.kumOlustur('127.0.0.1', AN);
  const servis = servisOlustur({ store, ana: () => ana, ariza: { acik: true, yazabilir }, simdi: () => an });
  const liste = servis.baslangic(kum).kontrolListeleri.forklift;
  const kontrol = (kim, nok = []) => servis.kontrolKaydet(kum, { ekipman: FL, kisi: kim, sonuc: liste.map((m) => ({ madde: m.kod, durum: nok.includes(m.kod) ? 'nok' : 'ok' })) });
  const etiket = (g) => servis.etiketAc(kum, { ekipman: FL, kisi: OP, renk: 'kirmizi', aciklama: 'Direksiyon sert', ...g });
  return { store, servis, liste, kum, kontrol, etiket, ilerle: (ms) => { an += ms; } };
}
const kod = (durum, k) => (e) => e.durum === durum && (!k || e.kod === k);

test('etiketsiz emniyet sorunu vardiya değişince de durur, 7 gün izlenir', () => {
  const { servis, liste, kum, kontrol, ilerle } = kur();
  const emniyet = liste.find((m) => m.emniyet).kod;
  kontrol(OP, [emniyet]);
  const duruyor = () => (servis.ekipmanlar(kum).ekipmanlar.find((e) => e.kod === FL).duruyor ?? []).includes('emniyet');
  assert.equal(duruyor(), true);
  ilerle(GUN);
  assert.equal(duruyor(), true, 'ertesi gün');
  ilerle(5.9 * GUN);
  assert.equal(duruyor(), true, '7. gün dolmadan');
  ilerle(0.2 * GUN);
  assert.equal(duruyor(), false, '7 gün dolunca');
});

test('emniyet maddesi beyaz etiketle bildirilemez', () => {
  const { liste, etiket } = kur();
  const madde = liste.find((m) => m.emniyet).kod;
  assert.throws(() => etiket({ renk: 'beyaz', madde }), /Emniyet maddesi kırmızı/);
  assert.equal(etiket({ madde }).etiket?.renk ?? 'kirmizi', 'kirmizi');
});

test('hedef tarih: dün olmaz, bugün olur; 90 gün ileri olur, 91 gün olmaz', () => {
  const { servis, kum, etiket } = kur();
  const id = servis.etiketler(kum, (etiket({}), {})).etiketler[0].id;
  const ata = (hedefTarih) => servis.etiketAta(kum, id, { kisi: SEF, hedefTarih });
  assert.throws(() => ata('2026-11-23'), /geçmişte/);
  ata('2026-11-24');
  ata('2027-02-22');
  assert.throws(() => ata('2027-02-23'), /90 gün/);
});

test('ayrılan kişi sorumlu yapılamaz', () => {
  const ana = { ...veri, kisiler: veri.kisiler.map((k) => (k.kod === TK ? { ...k, pasif: true } : k)) };
  const { servis, kum, etiket } = kur({ ana });
  etiket({});
  const id = servis.etiketler(kum).etiketler[0].id;
  assert.throws(() => servis.etiketAta(kum, id, { kisi: SEF, sorumlu: TK }), kod(400, 'pasif'));
});

test('çözümü yalnız etiketi açan ya da yönetici reddeder', () => {
  const { servis, kum, etiket } = kur();
  etiket({});
  const id = servis.etiketler(kum).etiketler[0].id;
  servis.etiketKapat(kum, id, { kisi: TK, not: 'Hortum değişti' });
  assert.throws(() => servis.etiketAsama(kum, id, { eylem: 'reddet', kisi: OP2, neden: 'Olmadı' }), kod(403, 'yetki'));
  servis.etiketAsama(kum, id, { eylem: 'reddet', kisi: OP, neden: 'Direksiyon hâlâ sert' });
  assert.equal(servis.etiketler(kum).etiketler[0].durum, 'acik');
});

test('deneme alanının arızası gerçek Arıza Defteri kuyruğuna girmez, kurumunki girer', () => {
  const tur = veri.arizaTurleri.find((t) => t.tip === 'forklift' && t.kayip === 'ariza').kod;
  for (const [secilen, beklenen] of [[null, 'benzetim'], ['ana', 'bekliyor']]) {
    const { store, servis, kum, etiket } = kur({ kum: secilen, yazabilir: true });
    etiket({ durus: true, tur });
    const id = servis.etiketler(kum).etiketler[0].id;
    assert.deepEqual(store.gidenler(kum, id).map((x) => x.durum), [beklenen], kum);
  }
});

test('parça beklenen süre iş süresine yazılmaz', () => {
  const s = asamaSureleri({ olusturma: AN, durum: 'acik' }, [
    { yeni: 'mudahale', zaman: AN + 10 * DK }, { yeni: 'beklemede', eski: 'mudahale', neden: 'parca', zaman: AN + 30 * DK },
    { yeni: 'mudahale', eski: 'beklemede', zaman: AN + 150 * DK }, { yeni: 'onay', eski: 'mudahale', zaman: AN + 165 * DK },
  ], AN + 300 * DK);
  assert.deepEqual([s.beklemeDk, s.isDk, s.beklemedeDk, s.beklemedeNeden.parca], [10, 35, 120, 120]);
});
