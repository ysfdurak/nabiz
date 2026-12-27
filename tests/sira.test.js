// Uzun hesap sıra verir (27 Aralık 2026): beş eşzamanlı ağır istekte /healthz on saniyeler bekliyordu.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bitir, sirali } from '../server/sira.js';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../server/store.js';
import { servisOlustur } from '../server/servis.js';
import { arizaDefteriIstemcisi } from '../server/entegrasyon.js';

/** ms kadar işlemci yakan, toplam adım adımlık hesap. */
function* mesgul(adim, ms) { for (let i = 0; i < adim; i++) { const t = performance.now(); while (performance.now() - t < ms); yield; } return adim; }

test('beş hesap birlikte sürerken kısa istek en çok bir parça bekler; sonuçlar tek seferde koşanla aynı', async () => {
  // Saat yerine sıra sayılır: yüklü makinede de aynı sonucu verir. Kısa istek her olay döngüsünde bir kez çalışabilmeli.
  let tur = 0, acik = true;
  const kisa = (function don() { return new Promise((r) => { const f = () => { tur++; if (acik) setImmediate(f); else r(); }; setImmediate(f); }); })();
  const s = await Promise.all([1, 2, 3, 4, 5].map(() => sirali(mesgul(20, 2), 4)));
  acik = false; await kisa;
  assert.deepEqual(s, [20, 20, 20, 20, 20]);
  assert.ok(tur >= 25, `100 adımlık iş en az 25 parçada koşmalı, araya ${tur} kısa istek girdi`);
  assert.equal(bitir(mesgul(3, 0)), 3);
});

test('hata fırlatan ya da ilk adımda biten hesap sırayı tıkamaz', async () => {
  await assert.rejects(sirali((function* () { yield; throw new Error('bozuk'); })()), /bozuk/);
  assert.equal(await sirali((function* () { return 7; })()), 7);
});

test('Özet ve olgunluk elle sayılanla aynı: hızlı kontrol, kişi sırası, sorunlu maddeler; HTTP yolu eşzamanlı yolla aynı', async () => {
  const SIMDI = Date.parse('2026-12-21T12:00:00+03:00'), G = Date.parse('2026-12-21T08:05:00+03:00'), SN = 1000;
  const store = openStore(join(mkdtempSync(join(tmpdir(), 'nabiz-sira-')), 'n.db')), ANA = JSON.parse(readFileSync(new URL('../veri/ana-veriler.json', import.meta.url), 'utf8'));
  const servis = servisOlustur({ store, ana: () => ANA, ariza: arizaDefteriIstemcisi({}), simdi: () => SIMDI });
  // Kum alanı 'ana'; hazır listelerde forklift 6 madde (en az 36 sn), konveyör 5 madde (30 sn). Tam sınırdaki kontrol hızlı değildir.
  const ekle = (ekipman, kisi, dk, sn, nok = []) => store.kontrolEkle('ana', { ekipman, kisi, gun: '2026-12-21', vardiya: 1, baslangic: G + dk * 60 * SN, bitis: G + dk * 60 * SN + sn * SN,
    sonuc: ['fren', 'catal', 'acil', 'bant'].map((madde) => ({ madde, durum: nok.includes(madde) ? 'nok' : 'ok' })) });
  ekle('FL-01', 'K-O01', 0, 35, ['fren']); ekle('FL-01', 'K-O01', 5, 36); ekle('KV-01', 'K-O02', 10, 29, ['acil']); ekle('KV-01', 'K-O02', 15, 30, ['bant', 'acil']); ekle('KV-02', 'K-O03', 20, 10);
  const o = servis.ozet('ana', { gun: 7 }, { kisiOlcu: true });
  assert.deepEqual([o.hizliKontrol.adet, o.hizliKontrol.oran, o.hizliKontrol.kisiler.map((x) => [x.kod, x.adet])], [3, 3 / 5, [['K-O03', 1], ['K-O02', 1], ['K-O01', 1]]], 'eşitlikte son hızlı kontrolü yeni olan önce');
  assert.deepEqual(o.sikMaddeler.map((x) => [x.ekipman, x.madde, x.adet]), [['KV-01', 'acil', 2], ['KV-01', 'bant', 1], ['FL-01', 'fren', 1]]);
  assert.equal(o.uyum.yapilan, 3, 'üç ekipmanın birer vardiyası');
  for (const [ad, ...a] of [['ozet', 'ana', { gun: 30 }], ['olgunluk', 'ana'], ['ekipmanlar', 'ana']]) assert.deepEqual(await servis.sirali(ad, ...a), servis[ad](...a), ad);
  store.close();
});
