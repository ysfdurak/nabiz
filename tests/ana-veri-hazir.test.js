// Kurumda Arıza Defteri'nden liste henüz okunmadıysa kişi ve ekipman listeleri boştur. Sunucu yeniden başlayınca iki servis
// birlikte açılır; yarım dakikalık deneme aralığı vardiyaya 30 sn'ye kadar boş kişi listesi gösteriyordu ve gece yük
// testinin kaydı bu boşluğa denk geldi (24 Aralık 2026: 12 tarayıcının hepsi kişi seçemedi). Eski kodda kırmızı:
// okunanaKadarDene yoktu, aralık sabit 30 sn'ydi.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { okunanaKadarDene } from '../server/ana-veri.js';

function kur(basariDenemesi) {
  let deneme = 0, okundu = false, saat = 0;
  const bekleyen = [];
  const ana = { okundu: () => okundu, yenile: async () => { deneme++; if (deneme >= basariDenemesi) okundu = true; return okundu; } };
  const zamanla = (f, ms) => { bekleyen.push({ f, ms }); return { unref() {} }; };
  const baslat = okunanaKadarDene(ana, { simdi: () => saat, zamanla });
  return { baslat, bekleyen, durum: () => ({ deneme, okundu }), ilerlet: async () => { const { f, ms } = bekleyen.shift(); saat += ms; await f(); return ms; } };
}

test('liste okunana kadar ilk iki dakika 2 sn aralıkla denenir, okununca durur', async () => {
  const k = kur(4);
  k.baslat();
  const araliklar = [];
  while (k.bekleyen.length) araliklar.push(await k.ilerlet());
  assert.deepEqual(araliklar, [2000, 2000, 2000, 2000]);
  assert.deepEqual(k.durum(), { deneme: 4, okundu: true });
});

test('iki dakika dolunca yarım dakikaya döner, denemeyi bırakmaz', async () => {
  const k = kur(Infinity);
  k.baslat();
  const araliklar = [];
  for (let i = 0; i < 64; i++) araliklar.push(await k.ilerlet());
  assert.equal(araliklar[0], 2000);
  assert.ok(araliklar.slice(0, 60).every((x) => x === 2000), 'ilk iki dakika hızlı');
  assert.equal(araliklar.at(-1), 30_000, 'sonra yavaş');
  assert.equal(k.bekleyen.length, 1, 'okunmadıkça bir sonraki deneme hep kurulu');
});

test('kurumda açılış hızlı denemeyi kurar (yarım dakikalık sabit aralık değil)', () => {
  const s = readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
  assert.match(s, /config\.mod === 'kurum' && !ana\.okundu\(\)\) okunanaKadarDene\(ana\)\(\)/);
  assert.doesNotMatch(s, /setInterval\(\(\) => \{ if \(!ana\.okundu\(\)\) ana\.yenile\(\); \}, 30_000\)/);
});
