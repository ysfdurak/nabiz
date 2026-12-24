// Kişiye PIN tanımlar (GIRIS=kisi; GIRIS=site'de mühendislik yöneticisinin kişi bazlı bölümleri açtığı PIN de bu). İlk mühendislik yöneticisinin PIN'i için ya da mühendislik yöneticisi ekranına erişilemediğinde kullanılır.
// Kullanım (sunucuda):  docker compose exec nabiz node server/pin.js K-S01        → rastgele 6 haneli PIN üretir ve yazar
//                       docker compose exec nabiz node server/pin.js K-S01 482913 → verilen PIN'i tanımlar
// PIN yalnız ekrana bir kez yazılır; veritabanında scrypt özeti tutulur. Kişinin açık oturumları kapanır.
import { mkdirSync } from 'node:fs';
import { kok, loadConfig } from './config.js';
import { openStore } from './store.js';
import { anaVeriKaynagi } from './ana-veri.js';
import { arizaDefteriIstemcisi } from './entegrasyon.js';
import { pinTanimla } from './app.js';

const [kisi, pin] = process.argv.slice(2);
if (!kisi) {
  console.error('Kullanım: node server/pin.js <kişi kodu> [PIN]');
  process.exit(2);
}
const config = loadConfig();
mkdirSync(config.dataDir, { recursive: true });
const store = openStore(config.dbFile);
const ariza = arizaDefteriIstemcisi({ url: config.arizaUrl, anahtar: config.arizaAnahtari });
const ana = anaVeriKaynagi({ store, ariza, kok, kurum: config.mod === 'kurum', log: () => {} });
await ana.yenile(); // az önce eklenen kişi de bulunsun (ulaşılamazsa son okunan liste)
const kisiler = ana.al().kisiler;
const k = kisiler.find((x) => x.kod === kisi);
if (!k) {
  console.error(`Kişi tanınmıyor: ${kisi}. Bilinen kodlar: ${kisiler.map((x) => x.kod).join(', ')}`);
  process.exit(1);
}
const verilen = pinTanimla(store, k.kod, pin);
store.izEkle(Date.now(), 'sunucu', k.kod, 'pin', null);
console.log(`${k.ad} (${k.kod}, ${k.rol}) için PIN: ${verilen}`);
store.close();
