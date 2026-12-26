// Ortak çatı paket 1 (içe aktarma, web/ice-aktarma.js): kontrol listesi CSV'si artık projenin kendi okuyucusuyla değil
// ortak paketle okunur (22 Aralık 2026). Bölüm 1 ve 2 eski kodda kırmızıydı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, kok } from '../server/config.js';
import { openStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { anaVeriKaynagi } from '../server/ana-veri.js';
import { arizaDefteriIstemcisi } from '../server/entegrasyon.js';
import { ornekGecmis } from '../src/cekirdek/ornek.js';
import { anMs } from '../src/cekirdek/zaman.js';

const SIMDI = anMs('2026-12-22', 10, 30);
async function kur() {
  const config = loadConfig({ MOD: 'demo', DATA_DIR: mkdtempSync(join(tmpdir(), 'nabiz-ice-')), APP_URL: 'https://nabiz.ornek.test/' });
  const store = openStore(join(config.dataDir, 'n.db'));
  const ariza = arizaDefteriIstemcisi({});
  const ana = anaVeriKaynagi({ store, ariza, kok });
  const app = createApp({ config, store, ana: ana.al, ariza, simdi: () => SIMDI });
  app.ornekKaynagi(() => ornekGecmis(ana.al(), SIMDI));
  const server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const adres = `http://127.0.0.1:${server.address().port}`;
  let cerez = '';
  const iste = async (yol, json) => {
    const r = await fetch(adres + yol, { method: json ? 'POST' : 'GET', headers: { ...(cerez ? { cookie: cerez } : {}), ...(json ? { 'content-type': 'application/json' } : {}) }, body: json ? JSON.stringify(json) : undefined });
    const yeni = r.headers.getSetCookie().map((c) => c.split(';')[0]);
    if (yeni.length) cerez = yeni.join('; ');
    const metin = await r.text();
    return { durum: r.status, metin, govde: (r.headers.get('content-type') || '').includes('json') ? JSON.parse(metin) : null };
  };
  await iste('/v1/baslangic');
  return { iste, ice: (csv, ek = {}) => iste('/v1/tanimlar/kontrol/ice', { kisi: 'K-EYILDIRIM', csv, ...ek }), kapat: () => new Promise((r) => server.close(r)) };
}
const BAS = 'Tip;Kod;Madde;Renk;Emniyet;Arıza türü;Durum\r\n';

test('tarayıcı dosyayı bayt olarak okuyup ortak paketle çözer (Windows-1254)', async () => {
  const kaynak = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(kaynak, /await f\.text\(\)/, 'File.text() 1254 dosyada Türkçe harfleri sessizce bozar');
  assert.match(kaynak, /metinCoz\(new Uint8Array\(await f\.arrayBuffer\(\)\)\)/);
  const { metinCoz } = await import('../web/ice-aktarma.js');
  // Türkçe Excel "CSV (virgülle ayrılmış)": "Çatal uçları sağlam"
  const bayt = Uint8Array.from([0xC7, 0x61, 0x74, 0x61, 0x6C, 0x20, 0x75, 0xE7, 0x6C, 0x61, 0x72, 0xFD, 0x20, 0x73, 0x61, 0xF0, 0x6C, 0x61, 0x6D]);
  assert.deepEqual(metinCoz(bayt), { metin: 'Çatal uçları sağlam', kodlama: 'windows-1254' });
});

test('hata Excel\'deki satır numarasını söyler: aradaki boş satır sayıyı kaydırmaz', async () => {
  const { ice, kapat } = await kur();
  try {
    const r = await ice(BAS + 'forklift;;Fren tutuyor;kırmızı;evet;;\r\n;;;;;;\r\n\r\nuçak;;Kanat sağlam;beyaz;;;\r\n');
    assert.equal(r.durum, 400);
    assert.match(r.govde.hata, /^5\. satır/);
  } finally { await kapat(); }
});

test('dışa aktarılan dosya geri okunur; formül koruması (\') metne girmez', async () => {
  const { iste, ice, kapat } = await kur();
  try {
    const k = await ice(BAS + "forklift;yuk;\"'+2 °C altında ısıtıcı açık\";beyaz;;;\r\n");
    assert.equal(k.durum, 200, k.metin);
    assert.equal(k.govde.kontrolListeleri.forklift.find((m) => m.kod === 'yuk').metin, '+2 °C altında ısıtıcı açık');
    const disa = (await iste('/v1/disa/kontrol-listeleri.csv')).metin;
    const geri = await ice(disa, { dene: true });
    assert.equal(geri.durum, 200, geri.metin);
  } finally { await kapat(); }
});

test('büyük harfli İngilizce başlık, virgül ayraç; "Örnek" ile başlayan gerçek madde sessizce atılmaz', async () => {
  const { ice, kapat } = await kur();
  try {
    const r = await ice('TYPE,CODE,ITEM,COLOUR,SAFETY\nforklift,num,Örnek koli palette sabit,WHITE,NO\n');
    assert.equal(r.durum, 200, r.metin);
    assert.ok(r.govde.kontrolListeleri.forklift.some((m) => m.kod === 'num' && m.renk === 'beyaz'));
  } finally { await kapat(); }
});

test('boş, başlıksız ve sınırı aşan dosya anlaşılır iletiyle reddedilir', async () => {
  const { ice, kapat } = await kur();
  try {
    assert.equal((await ice('   ')).durum, 400);
    assert.match((await ice('a;b\r\nc;d\r\n')).govde.hata, /Tip.*Madde/);
    assert.match((await ice(BAS)).govde.hata, /en az bir madde/);
  } finally { await kapat(); }
});
