// Zaman matrisinin sunucusu (sablonlar/ekran-testleri/zaman_matrisi.py; 1 Ocak 2027, ysfdurak.com#887 karar 8): Nabız, saati
// istek başına değiştirilebilir olarak açılır. Tarayıcının saatini sabitlemek yetmez: deneme alanının örnek geçmişi, vardiya,
// "bugün", gecikme, sabah özeti ve "son N gün" hesapları sunucuda. Matris her isteğe o anı X-Test-Saat başlığıyla ekler; başlık
// o isteğin simdi()'si olur (AsyncLocalStorage), böylece anlar paralel denenebilir (tek sunucu saati paralel anlarda birbirini
// ezer: Zimmet, 25 Aralık 2026). Yeni deneme alanı o anda üretilmiş örnek geçmişle açılır (gece yarısı, vardiya değişimi,
// yılbaşı, ay sonu). Yalnız testte; npm start'ta bu yol yok. Arıza Defteri ve Nabız Analiz (verilirse) gerçek saatte kalır.
//   MOD=demo DATA_DIR=./tmp/zaman PORT=8083 APP_URL=http://localhost:8083/ node tests/ekran/zaman-sunucu.js
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { acilisHatalari, kok, loadConfig } from '../../server/config.js';
import { openStore } from '../../server/store.js';
import { createApp } from '../../server/app.js';
import { anaVeriKaynagi } from '../../server/ana-veri.js';
import { analizIstemcisi, arizaDefteriIstemcisi } from '../../server/entegrasyon.js';
import { ornekGecmis } from '../../src/cekirdek/ornek.js';

const saat = new AsyncLocalStorage();
const simdi = () => saat.getStore() ?? Date.now();
const config = loadConfig({ MOD: 'demo', ...process.env });
const hatalar = acilisHatalari(config);
if (hatalar.length) { console.error(hatalar.join('\n')); process.exit(1); }
mkdirSync(config.dataDir, { recursive: true });
const store = openStore(config.dbFile);
const ariza = arizaDefteriIstemcisi({ url: config.arizaUrl, anahtar: config.arizaAnahtari });
const analiz = analizIstemcisi({ url: config.analizUrl });
const ana = anaVeriKaynagi({ store, ariza, kok, kurum: false, log: console.log });
await ana.yenile();
const app = createApp({ config, store, ana: ana.al, ariza, analiz, log: console.log, simdi });
app.ornekKaynagi(() => ornekGecmis(ana.al(), simdi()));
createServer((istek, yanit) => {
  const an = Date.parse(istek.headers['x-test-saat'] || '');
  return Number.isNaN(an) ? app.handle(istek, yanit) : saat.run(an, () => app.handle(istek, yanit));
}).listen(config.port, config.host, () => console.log(`Nabız zaman sunucusu: ${config.appUrl}`));
