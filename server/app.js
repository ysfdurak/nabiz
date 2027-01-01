// HTTP katmanı: alan (kum) çözümleme, giriş, /v1 API, fotoğraf, QR, MCP ve arayüz dosyaları.
// Kural içermez: kimin hangi alanda çalıştığını belirler, isteği servise iletir, hatayı HTTP'ye çevirir.
import { VARSAYILAN, saatDilimi } from '../src/cekirdek/saat-dilimi.js';
import { dilleCalistir } from './i18n.js';
import { adCevirici, adlariSar } from './adlar-en.mjs';
import evrenAdlari from '../veri/evren/evren.json' with { type: 'json' };
import { createHash, randomBytes, randomInt, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import QRCode from 'qrcode';
import { gercekIp, sinirAnahtari } from './gercek-ip.js';
import { FOTO_SINIRI, KuralHatasi, servisOlustur } from './servis.js';
import { createMcpHandler } from './mcp.js';
import { setImmediate as siraVer } from 'node:timers/promises';
import { csv, csvGonder, hucre } from './csv.js';
import { kancaOlustur } from './kanca.js';
import { istanbulGunu } from '../src/cekirdek/zaman.js';
import { ayrilisSuzgeci } from '../src/cekirdek/kurallar.js';
import { SEF_ONEK } from './store.js';
import { anahtarBul, sunulanAnahtar } from './ortak-mcp.js';
import { statikSunucu } from './statik.js';

const TURLER = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const GOVDE_SINIRI = 16 * 1024;
// olcum.ysfdurak.com: ortak ölçüm betiği ve olay gönderimi (betik yalnız resmî adreste yüklenir, web/app.js).
// blob: yalnız fotoğraf önizlemesi için (telefonda seçilen resim gönderilmeden önce gösterilir).
const CSP = "default-src 'self'; script-src 'self' https://olcum.ysfdurak.com; style-src 'self'; img-src 'self' data: blob:; connect-src 'self' https://olcum.ysfdurak.com; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
const ALAN_CEREZI = 'nabiz_alan';
const OTURUM_CEREZI = 'nabiz_oturum';
// Ortak girişli kurumda (GIRIS=site) şefin kendi PIN'iyle açtığı kısa doğrulama: kişi bazlı bölümler (kullanıcı kararı 18 Aralık 2026)
const SEF_CEREZI = 'nabiz_sef';
const SEF_DAKIKA = 15;
const PIN_BICIMI = /^\d{6,8}$/;

/** PIN özeti: scrypt (yavaş, tuzlu). Kişi kodu tuzun parçası: aynı PIN iki kişide aynı özeti vermez. */
// olay-dongusu-izinli: yalnız PIN tanımlarken (mühendislik yöneticisi ya da sunucu komutu, seyrek). Girişte doğrulama
// pinOzetiAsync ile arka iş parçacığında yapılır (ysfdurak.com hata defteri: olay döngüsünde engelleyen iş, 21 Aralık 2026).
export const pinOzeti = (kisi, pin, tuz) => scryptSync(`${kisi}:${pin}`, tuz, 32).toString('hex'); // olay-dongusu-izinli: yukarıda
/** Aynı özet, arka iş parçacığında: vardiya başı PIN girişleri olay döngüsünü (bütün istekleri) bekletmez. */
export const pinOzetiAsync = (kisi, pin, tuz) => new Promise((ok, hata) =>
  scrypt(`${kisi}:${pin}`, tuz, 32, (err, k) => (err ? hata(err) : ok(k.toString('hex')))));
export const pinUret = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
/** Bir kişiye PIN tanımlar (sunucu komutu ve mühendislik yöneticisi ekranı aynı fonksiyonu kullanır). */
export function pinTanimla(store, kisi, pin = pinUret(), zaman = Date.now()) {
  if (!PIN_BICIMI.test(pin)) throw new KuralHatasi(__('PIN 6-8 rakam olmalı.'));
  const tuz = randomBytes(16).toString('hex');
  store.pinYaz(kisi, tuz, pinOzeti(kisi, pin, tuz), zaman);
  store.oturumlariKapat(kisi); // eski PIN'le açılmış oturumlar kapanır
  return pin;
}

/**
 * @param {object} o
 * @param {ReturnType<import('./config.js').loadConfig>} o.config
 * @param {ReturnType<import('./store.js').openStore>} o.store
 */
const SURUM = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

export function createApp({ config, store, ana: anaHam, ariza, analiz, log = () => {}, simdi = Date.now }) {
  // Arıza Defteri'nde ayrılış tarihi geçmiş kişi pasif sayılır: seçimde düşer, giremez, yeni kayıtta kullanılmaz (18 Aralık 2026)
  const ana = ayrilisSuzgeci(anaHam, () => istanbulGunu(simdi()));
  const BASLANGIC = simdi();
  // Web kancası (KANCA_URL): yalnız kurum verisindeki (demo alanı değil) etiketler kurumun sistemine gider.
  const kanca = kancaOlustur({ ...config.kanca, proje: 'nabiz', surum: SURUM, depo: config.mod === 'kurum' ? store.db : null, gunluk: log }); // kalıcı kuyruk: kurum veritabanında
  const servis = servisOlustur({ store, ana, ariza, analiz, appUrl: config.appUrl, simdi });
  const ozet = (v) => createHash('sha256').update(String(v)).digest();
  const mcpAnahtarlari = config.mcpAnahtarlari.map((a) => ({ ozet: ozet(a) }));
  const sifreOzeti = config.siteSifresi ? ozet(config.siteSifresi) : null;
  const mcp = config.mcpEnabled ? createMcpHandler({ servis, demo: config.mod !== 'kurum', log }) : null;
  const tuz = store.tuz();
  const appOrigin = new URL(config.appUrl).origin;

  const statikGonder = statikSunucu();
  const dosyalar = new Map();
  for (const ad of readdirSync(config.webDir)) {
    if (TURLER[extname(ad)]) dosyalar.set('/' + ad, { tur: TURLER[extname(ad)], icerik: readFileSync(join(config.webDir, ad)) });
  }
  // Kurum geri bildirimi (ysfdurak.com/sablonlar/geri-bildirim): index.html'deki <meta name="geri-bildirim"> etiketine
  // NABIZ_GERI_BILDIRIM_ADRES (data-adres: GitHub ve geliştirici adresi gizlenir) ya da NABIZ_GERI_BILDIRIM=kapali (data-kapali)
  // yazılır. Kurum hazır imajı kullandığı için ayar dosyadan değil ortamdan gelir.
  // Kurulumun saat dilimi her sayfanın <html> etiketine yazılır; tarayıcı tarih ve saati ona göre gösterir (web/saat-dilimi.js).
  if (saatDilimi() !== VARSAYILAN) for (const [yol, x] of dosyalar) if (yol.endsWith('.html')) x.icerik = Buffer.from(x.icerik.toString('utf8').replace('<html ', `<html data-saat-dilimi="${saatDilimi().replace(/[^A-Za-z0-9_+/-]/g, '')}" `));
  const anaSayfa = dosyalar.get('/index.html');
  if (anaSayfa) anaSayfa.icerik = Buffer.from(geriBildirimMeta(anaSayfa.icerik.toString('utf8'), config.geriBildirim));

  const ipOzeti = (req) => ozet(tuz + sinirAnahtari(gercekIp(req))).toString('base64url').slice(0, 22);
  // Geçici yük testi anahtarı (YUK_TESTI_ANAHTARI): yalnız tanımlıyken ve X-Yuk-Testi başlığı tutuyorsa istek
  // sınırlara girmez. Tek IP'den çok kullanıcıyı taklit eden test, korumayı değil kapasiteyi ölçebilsin diye.
  const yukOzet = config.yukTestiAnahtari ? ozet(config.yukTestiAnahtari) : null;
  const yukTestiMi = (req) => {
    const v = req.headers['x-yuk-testi'];
    return !!yukOzet && typeof v === 'string' && v.length > 0 && timingSafeEqual(ozet(v), yukOzet);
  };
  const testIstekleri = new WeakSet();
  const pencere = new Map();
  /** Bellekte kayan pencere sınırı: anahtar başına `sinir` istek / `sureMs`. Yük testi isteği sayılmaz. */
  function sinirla(anahtar, sinir, sureMs, req) {
    if (req && testIstekleri.has(req)) return true;
    const an = simdi();
    const k = pencere.get(anahtar);
    if (!k || an - k.bas > sureMs) { pencere.set(anahtar, { bas: an, sayi: 1, sure: sureMs }); return true; }
    return ++k.sayi <= sinir;
  }

  /**
   * Yalnız BAŞARISIZ girişi sayan sınır. Vardiya başında bütün operatörler aynı şirket ağından (tek dış IP, NAT) ve
   * çoğu zaman ortak tabletten girer; başarılı girişleri de saymak 6. kişiyi 15 dakika kilitliyordu. Kaba kuvvet
   * koruması yanlış tahmin sayısıdır. Yük testi isteği de sayılır: tek IP'den 1000 sanal kullanıcı NAT'ı taklit eder.
   */
  const hatalar = new Map();
  const hataDolu = (anahtar, sinir, sureMs) => {
    const k = hatalar.get(anahtar);
    return !!k && simdi() - k.bas <= sureMs && k.sayi >= sinir;
  };
  const hataSay = (anahtar, sureMs) => {
    const an = simdi(), k = hatalar.get(anahtar);
    if (!k || an - k.bas > sureMs) hatalar.set(anahtar, { bas: an, sayi: 1, sure: sureMs });
    else k.sayi++;
  };
  const GIRIS_IP_HATA = 20, GIRIS_KISI_HATA = 5, GIRIS_PENCERE = 15 * 60_000;

  function cerezler(req) {
    const c = {};
    for (const p of String(req.headers.cookie || '').split(';')) {
      const i = p.indexOf('=');
      if (i > 0) c[p.slice(0, i).trim()] = p.slice(i + 1).trim();
    }
    return c;
  }
  function cerezYaz(res, ad, deger, saniye) {
    const onceki = res.getHeader('Set-Cookie') || [];
    res.setHeader('Set-Cookie', [...[].concat(onceki), `${ad}=${deger}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${saniye}${config.guvenliCerez ? '; Secure' : ''}`]);
  }

  function basliklar(res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    // Kamera: yalnız bu site (fotoğraf için dosya seçici kamerayı açar); konum, mikrofon kapalı.
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()');
    res.setHeader('Content-Security-Policy', CSP);
  }
  function json(res, durum, veri) {
    res.statusCode = durum;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(veri));
  }

  /**
   * CSV'yi parça parça yazar: biçim csv.js › csv() ile aynıdır, dosya bellekte bütün olarak kurulmaz. İstemci yavaşsa beklenir,
   * koparsa okuma durur. Parçalar arasında sıra başka isteklere verilir. Yazarken hata olursa bağlantı koparılır: yanıt düzgün
   * bitirilseydi yarım dosya tam sanılırdı.
   */
  async function csvAkisi(req, res, dosyaAdi, basliklar, parcalar) {
    const en = globalThis.I18N_DIL() === 'en', ayrac = en ? ',' : ';';
    // İngilizce demoda kişi adları çevrilir: adlar-en.mjs yalnız res.end'i sarar, akışta parça burada çevrilir
    const cevir = req.adlarTr && adlar ? adlar.en : (x) => x;
    const yaz = (satirlar) => cevir(satirlar.map((r) => r.map((v) => hucre(v, en)).join(ayrac) + '\r\n').join(''));
    const bosalsin = () => new Promise((coz) => {
      const bitti = () => { res.off('drain', bitti); res.off('close', bitti); coz(); };
      res.once('drain', bitti); res.once('close', bitti);
    });
    res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${dosyaAdi.replace(/[^A-Za-z0-9._-]/g, '-')}"`, 'cache-control': 'no-store' });
    if (req.method === 'HEAD') return void res.end();
    try {
      // Başlık ilk parçayla, son parça res.end ile gider: tek parçalık (küçük) dosya bir seferde biter
      let bas = '\uFEFF' + yaz([basliklar]);
      const oku = parcalar[Symbol.iterator]();
      let a = oku.next();
      while (!a.done) {
        const satirlar = a.value;
        a = oku.next();
        const parca = bas + yaz(satirlar);
        bas = '';
        if (a.done) return void res.end(parca);
        if (res.destroyed) return void oku.return?.();
        if (!res.write(parca)) await bosalsin(); await siraVer(); // hızlı istemcide drain aynı turda gelir: sıra her parçada verilir, yoksa /healthz bekler
      }
      res.end(bas);
    } catch (err) {
      log(`Beklenmeyen hata: ${err?.stack || err}`);
      res.destroy(err);
    }
  }

  /** Gövdeyi okur; sınır aşılırsa okumayı keser (beyana güvenmez, sayarak). */
  function govdeOku(req, sinir) {
    return new Promise((resolve, reject) => {
      if (Number(req.headers['content-length'] || 0) > sinir) {
        req.resume();
        return reject(new KuralHatasi(__('İstek çok büyük.'), { durum: 413 }));
      }
      let boyut = 0;
      const parcalar = [];
      req.on('data', (p) => {
        boyut += p.length;
        if (boyut > sinir) { reject(new KuralHatasi(__('İstek çok büyük.'), { durum: 413 })); req.destroy(); } else parcalar.push(p);
      });
      req.on('end', () => resolve(Buffer.concat(parcalar)));
      req.on('error', reject);
    });
  }
  async function jsonOku(req) {
    const ham = await govdeOku(req, GOVDE_SINIRI);
    try {
      const v = ham.length ? JSON.parse(req.adlarTr?.(ham.toString('utf8')) ?? ham.toString('utf8')) : {};
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error();
      return v;
    } catch {
      throw new KuralHatasi(__('İstek gövdesi geçerli JSON nesnesi olmalı.'));
    }
  }

  /** Geçerli kurum oturumu ({ kisi }: GIRIS=kisi ise oturumu açan kişi, değilse null) ya da null. */
  function oturum(req) {
    const c = cerezler(req)[OTURUM_CEREZI];
    if (!c || !/^[A-Za-z0-9_-]{43}$/.test(c)) return null;
    const o = store.oturumOku(ozet(c).toString('hex'), simdi());
    // Şef doğrulama anahtarı aynı tabloda 'sef:' önekiyle durur; site oturumu yerine geçmez
    return o && !String(o.kisi ?? '').startsWith(SEF_ONEK) ? o : null;
  }

  /** Ortak girişte şefin PIN'le açtığı doğrulama: şefin kişi kodu ya da null. */
  function sefDogrulamasi(req) {
    const c = cerezler(req)[SEF_CEREZI];
    if (!c || !/^[A-Za-z0-9_-]{43}$/.test(c)) return null;
    const o = store.oturumOku(ozet(c).toString('hex'), simdi());
    return o && String(o.kisi ?? '').startsWith(SEF_ONEK) ? o.kisi.slice(SEF_ONEK.length) : null;
  }

  /** Bu istek hangi alanda? Geçerli oturum → 'ana'. Demo → ziyaretçinin alanı (yoksa olustur=true ise açılır). */
  function alan(req, res, { olustur = false } = {}) {
    const c = cerezler(req);
    if (oturum(req)) return 'ana';
    if (config.mod === 'kurum') throw new KuralHatasi(__('Giriş gerekli.'), { durum: 401, kod: 'giris', girisModu: config.girisModu });
    const mevcut = c[ALAN_CEREZI];
    if (mevcut && /^[A-Za-z0-9_-]{24}$/.test(mevcut) && store.kumVar(mevcut)) {
      store.kumDokun(mevcut, simdi());
      return mevcut;
    }
    if (!olustur) throw new KuralHatasi(__('Deneme alanın bulunamadı; sayfayı yenile.'), { durum: 401, kod: 'alan_yok' });
    if (store.kumSayisi() >= config.demoAzamiAlan) throw new KuralHatasi(__('Şu an çok sayıda deneme alanı açık. Biraz sonra yeniden dene.'), { durum: 503, kod: 'dolu' });
    const ip = ipOzeti(req);
    // Yük testinde her alan ayrı sayılır (IP başına günlük alan sınırı ölçümü bozmasın); toplam alan sınırı yine geçerli.
    if (!testIstekleri.has(req) && !store.hakDus(istanbulGunu(simdi()), `ip:${ip}`, config.ipGunlukAlan)) throw new KuralHatasi(__('Bugün bu bağlantıdan çok sayıda deneme alanı açıldı. Yarın yeniden dene.'), { durum: 429, kod: 'sinir' });
    const id = store.kumOlustur(ip, simdi());
    store.ornekYukle(id, ornekUret());
    cerezYaz(res, ALAN_CEREZI, id, config.demoSaat * 3600);
    return id;
  }
  let ornekUret = () => ({ kontroller: [], etiketler: [] });

  const kisiGirisi = config.girisModu === 'kisi';
  /** Kişinin PIN'i doğru mu (sabit sürede karşılaştırılır; PIN'i tanımlı olmayan kişi için false). Özet arka iş
   *  parçacığında hesaplanır. DİKKAT (hata defteri "Aynı anda gönderilen PIN denemeleri kilidi aştı"): bu await
   *  sırasında başka denemeler sayaca yazılabilir; çağıran kişi sınırını await'ten SONRA yeniden sormalı. */
  async function pinDogruMu(kod, pin) {
    const k = ana().kisiler.find((x) => x.kod === kod);
    const kayit = k ? store.pinOku(k.kod) : null;
    if (!kayit || typeof pin !== 'string' || !PIN_BICIMI.test(pin)) return false;
    const gelen = await pinOzetiAsync(k.kod, pin, kayit.tuz);
    return timingSafeEqual(Buffer.from(gelen, 'hex'), Buffer.from(kayit.ozet, 'hex'));
  }
  const KISI_SINIRI_ILETI = () => __('Bu kişi için çok fazla deneme. 15 dakika sonra yeniden dene ya da mühendislik yöneticisinden PIN’ini yenilemesini iste.');
  const girisVar = kisiGirisi || !!sifreOzeti;

  async function giris(req, res) {
    // IP başına ve kişi başına yalnız yanlış denemeler sayılır (yukarıdaki hataDolu/hataSay); yük testinde de geçerli.
    if (!girisVar) throw new KuralHatasi(__('Bu kurulumda giriş tanımlı değil.'), { durum: 404, kod: 'yok' });
    const ipAnahtar = `giris:${ipOzeti(req)}`;
    const agDolu = hataDolu(ipAnahtar, GIRIS_IP_HATA, GIRIS_PENCERE);
    // Ortak site şifresinde kişi başı sınır yok: ağ sınırı dolunca doğru şifre de bekler (tahmin sınırsız kalmasın)
    if (agDolu && !kisiGirisi) throw new KuralHatasi(__('Bu ağdan çok fazla yanlış deneme yapıldı. 15 dakika sonra yeniden dene.'), { durum: 429, kod: 'sinir' });
    const g = await jsonOku(req);
    if (kisiGirisi) {
      // Kişi kodu + PIN. Kişi başına da sınır: aynı kişiye farklı cihazlardan tahmin yapılamasın.
      const kod = typeof g.kisi === 'string' ? g.kisi : '';
      if (hataDolu(`giris-kisi:${kod}`, GIRIS_KISI_HATA, GIRIS_PENCERE)) throw new KuralHatasi(__('Bu kişi için çok fazla deneme. 15 dakika sonra yeniden dene ya da mühendislik yöneticisinden PIN’ini yenilemesini iste.'), { durum: 429, kod: 'sinir' });
      const dogru = await pinDogruMu(kod, g.pin);
      // Özet beklenirken eşzamanlı yanlışlar sayacı doldurmuş olabilir: sınır yeniden sorulur, doluysa doğru PIN de girmez
      if (dogru && hataDolu(`giris-kisi:${kod}`, GIRIS_KISI_HATA, GIRIS_PENCERE)) throw new KuralHatasi(KISI_SINIRI_ILETI(), { durum: 429, kod: 'sinir' });
      const kisi = ana().kisiler.find((k) => k.kod === kod);
      const kayit = kisi ? store.pinOku(kisi.kod) : null;
      if (!dogru) { hataSay(ipAnahtar, GIRIS_PENCERE); hataSay(`giris-kisi:${kod}`, GIRIS_PENCERE); }
      // Ağ sınırı (19 Aralık 2026 kararı): depoda telefonlar tek adresten çıkar; 20 yanlış bütün vardiyayı kilitliyordu.
      // Doğru PIN ağ sınırında da girer; yanlış PIN ağ sınırında 429 alır. Tahmini kişi başı sınır (5 / 15 dk) durdurur.
      if (!dogru && agDolu) throw new KuralHatasi(__('Bu ağdan çok fazla yanlış deneme yapıldı. Doğru PIN\'le girebilirsin; yanlışlar 15 dakika sayılır.'), { durum: 429, kod: 'sinir' });
      if (!dogru) throw new KuralHatasi(kisi && !kayit ? __('Bu kişiye henüz PIN tanımlanmamış; mühendislik yöneticisine başvur.') : __('Kişi ya da PIN yanlış.'), { durum: 401, kod: 'sifre' });
      // Ayrılan kişi (Arıza Defteri Tanımlar'da pasif) PIN'i bilse de giremez (ön test 18 Aralık 2026)
      if (kisi.pasif) throw new KuralHatasi(__('Bu kişi pasife alınmış; giriş yapamaz. Mühendislik yöneticisine başvur.'), { durum: 403, kod: 'pasif' });
      const anahtar = randomBytes(32).toString('base64url');
      store.oturumEkle(ozet(anahtar).toString('hex'), simdi() + config.oturumSaat * 3600e3, kisi.kod);
      cerezYaz(res, OTURUM_CEREZI, anahtar, config.oturumSaat * 3600);
      store.izEkle(simdi(), kisi.kod, null, 'giris', null);
      log(`Kurum alanına giriş: ${kisi.kod}.`);
      return { tamam: true, kisi: kisi.kod };
    }
    const dogru = typeof g.sifre === 'string' && timingSafeEqual(ozet(g.sifre), sifreOzeti);
    if (!dogru) { hataSay(ipAnahtar, GIRIS_PENCERE); throw new KuralHatasi(__('Şifre yanlış.'), { durum: 401, kod: 'sifre' }); }
    const anahtar = randomBytes(32).toString('base64url');
    store.oturumEkle(ozet(anahtar).toString('hex'), simdi() + config.oturumSaat * 3600e3);
    cerezYaz(res, OTURUM_CEREZI, anahtar, config.oturumSaat * 3600);
    log('Kurum alanına giriş yapıldı.');
    return { tamam: true };
  }

  function mcpYetkili(req, path) {
    return !!anahtarBul(sunulanAnahtar(req, path), mcpAnahtarlari);
  }

  async function v1(req, res, path, q) {
    const yazma = req.method === 'POST';
    if (yazma) {
      const origin = req.headers.origin;
      if (origin && origin !== appOrigin) return json(res, 403, { hata: __('İstek kaynağı reddedildi.') });
      const sfs = req.headers['sec-fetch-site'];
      if (sfs && !['same-origin', 'none'].includes(sfs)) return json(res, 403, { hata: __('İstek kaynağı reddedildi.') });
    } else if (req.method !== 'GET' && req.method !== 'HEAD') {
      return json(res, 405, { hata: __('Yöntem desteklenmiyor.') });
    }

    if (path === '/v1/giris' && yazma) return json(res, 200, await giris(req, res));
    if (path === '/v1/cikis' && yazma) {
      const c = cerezler(req)[OTURUM_CEREZI];
      if (c) store.oturumSil(ozet(c).toString('hex'));
      const sc = cerezler(req)[SEF_CEREZI];
      if (sc) store.oturumSil(ozet(sc).toString('hex'));
      cerezYaz(res, OTURUM_CEREZI, '', 0);
      cerezYaz(res, SEF_CEREZI, '', 0);
      return json(res, 200, { tamam: true });
    }

    // Kod biçimi Arıza Defteri'yle aynı (tanimlar.js KOD): FL-003 ve FRK-12'nin kartı ve QR'ı açılmıyordu (NB-01)
    const qr = /^\/v1\/qr\/([A-Z0-9]{2,4}-[A-Z0-9]{1,6})\.svg$/.exec(path);
    if (qr && !yazma) {
      const e = ana().ekipmanlar.find((x) => x.kod === qr[1]);
      if (!e) return json(res, 404, { hata: __('Ekipman bulunamadı.') });
      const svg = await QRCode.toString(`${config.appUrl}#/e/${e.kod}`, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 });
      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Content-Security-Policy', "default-src 'none'");
      return res.end(svg);
    }

    // Kurumda oturumsuz açılış beklenen durumdur (giriş ekranı): 200 ve giris:true ile söylenir, veri dönmez. 401 yalnız
    // korumalı uca yetkisiz istekte döner. Eskiden 401'di: her kurum ziyaretinde konsola "Failed to load resource … 401"
    // düşüyor, gece yük testinde her sanal kullanıcı bir hata sayılıyordu (her gece ~1000 hata, %0,6; hata bütçesinin
    // yarısından çoğu). Hata defteri: "Oturumsuz ziyaretçinin açılışı konsola 401 yazdı" (Pusula, Destek; 14 Aralık 2026).
    if (path === '/v1/baslangic' && !yazma && config.mod === 'kurum' && !oturum(req)) {
      return json(res, 200, { giris: true, girisModu: config.girisModu, mod: config.mod });
    }
    const kum = alan(req, res, { olustur: path === '/v1/baslangic' });
    // GIRIS=kisi: kurum alanında her yazma oturumdaki kişiye bağlanır (GH-011).
    const aktor = kum === 'ana' && kisiGirisi ? ana().kisiler.find((k) => k.kod === oturum(req)?.kisi) ?? null : null;
    if (kum === 'ana' && kisiGirisi && !aktor) throw new KuralHatasi(__('Oturumdaki kişi artık listede yok; yeniden giriş yap.'), { durum: 401, kod: 'giris' });
    // Oturum açıkken pasife alınan kişi (ayrıldı) 12 saatlik oturumla okumaya ve onay/ret gibi aşama işlerine devam ediyordu
    // Oturum satırı da silinir: yalnız reddedilince kişi yeniden etkinleşince eski çerez yine geçiyordu (1 Ocak 2027)
    if (aktor?.pasif) store.oturumlariKapat(aktor.kod);
    if (aktor?.pasif) throw new KuralHatasi(__('Bu kişi pasife alınmış; oturum kapandı.'), { durum: 401, kod: 'giris', girisModu: config.girisModu });
    const sefMi = aktor?.rol === 'sef';
    const ortakGiris = config.mod === 'kurum' && !kisiGirisi && kum === 'ana';
    /**
     * Gövdedeki kişiyi oturumdaki kişiyle bağlar; başkası adına kayıt yalnız mühendislik yöneticisi vekaletiyle ve izle.
     * sefOzel: ortak girişte (GIRIS=site) şefe özel yazma işi (atama, aşama: onay/ret, tanım, gönderim kişisi). Gövdedeki
     * kişi şefse, o şefin kendi PIN'iyle açtığı 15 dakikalık doğrulama gerekir (19 Aralık 2026 kararı): telefonda şefi
     * seçmek ya da gövdeye şefin kodunu yazmak yetmez. Teknisyenin kendi işi (kendine alma, kapatma) etkilenmez.
     */
    async function govde({ sefOzel = false } = {}) {
      const g = await jsonOku(req);
      if (sefOzel && ortakGiris) {
        const kim = typeof g.kisi === 'string' ? ana().kisiler.find((k) => k.kod === g.kisi) : null;
        if (kim?.rol === 'sef' && sefDogrulamasi(req) !== kim.kod) {
          throw new KuralHatasi(__('Bu iş mühendislik yöneticisine özel: Özet ekranında mühendislik yöneticisi PIN\'ini gir (15 dakika açık kalır), sonra yeniden dene.'), { durum: 403, kod: 'sef_pin' });
        }
        if (kim?.rol === 'sef') store.izEkle(simdi(), kim.kod, null, path, null);
      }
      if (!aktor) return g;
      if (g.kisi == null || g.kisi === aktor.kod) g.kisi = aktor.kod;
      else if (!sefMi) throw new KuralHatasi(__('Başkası adına kayıt açamazsın; kendi adınla giriş yaptın. (Vekaleten kayıt yalnız mühendislik yöneticisi içindir.)'), { durum: 403, kod: 'yetki' });
      store.izEkle(simdi(), aktor.kod, g.kisi === aktor.kod ? null : g.kisi, path, null);
      return g;
    }

    if (path === '/v1/baslangic' && !yazma) return json(res, 200, { ...servis.baslangic(kum), girisVar, girisModu: config.girisModu, oturumKisi: aktor?.kod ?? null, mod: config.mod });
    // Şef: PIN tanımlama/yenileme ve işlem izi (yalnız GIRIS=kisi).
    if (path === '/v1/pin' || path === '/v1/iz') {
      if (!aktor || !sefMi) return json(res, 403, { hata: __('Bu ekran yalnız mühendislik yöneticisi içindir.') });
      if (path === '/v1/iz' && !yazma) return json(res, 200, { iz: store.izListe(200) });
      if (path === '/v1/pin' && !yazma) return json(res, 200, { kisiler: store.pinliKisiler() });
      if (path === '/v1/pin' && yazma) {
        const g = await jsonOku(req);
        const hedef = ana().kisiler.find((k) => k.kod === g.kisi);
        if (!hedef) throw new KuralHatasi(__('Kişi tanınmıyor.'));
        const pin = pinTanimla(store, hedef.kod, g.pin ?? undefined, simdi());
        store.izEkle(simdi(), aktor.kod, hedef.kod, 'pin', null);
        return json(res, 200, { kisi: hedef.kod, pin, not: __('PIN yalnız şimdi gösterilir; kişiye elden ilet.') });
      }
    }
    if (path === '/v1/ekipman' && !yazma) return json(res, 200, await servis.sirali('ekipmanlar', kum));
    let m = /^\/v1\/ekipman\/([A-Z0-9]{2,4}-[A-Z0-9]{1,6})$/.exec(path);
    if (m && !yazma) return json(res, 200, await servis.ekipmanKarti(kum, m[1]));
    if (path === '/v1/kontrol' && yazma) return json(res, 201, servis.kontrolKaydet(kum, await govde()));
    if (path === '/v1/etiket' && yazma) {
      const e = servis.etiketAc(kum, await govde());
      if (kum === 'ana' && !e.tekrar) kanca.gonder('etiket_acildi', { id: e.id, ekipman: e.ekipman, renk: e.renk, durus: e.durus, emniyet: e.emniyet, sorumlu: e.sorumlu, hedef: e.hedef });
      return json(res, 201, e);
    }
    if (path === '/v1/etiket' && !yazma) return json(res, 200, servis.etiketler(kum, q));
    m = /^\/v1\/gonderim\/(\d{1,12})\/kisi$/.exec(path);
    if (m && yazma) return json(res, 200, servis.gonderimKisi(kum, m[1], await govde({ sefOzel: true })));
    if (path === '/v1/gonderim/yeniden' && yazma) return json(res, 200, servis.gonderimYeniden(kum, await govde({ sefOzel: true })));
    // Ortak girişli kurum (GIRIS=site): şef kişi bazlı bölümleri kendi PIN'iyle açar (kullanıcı kararı 18 Aralık 2026).
    // Telefonda seçilen kimlik (X-Nabiz-Kisi) tek başına yetmez. Doğrulama 15 dk sürer, işlem izine yazılır; { cikis: true } kapatır.
    if (path === '/v1/sef-pin' && yazma) {
      if (!ortakGiris) return json(res, 404, { hata: __('Bu kurulumda mühendislik yöneticisi PIN adımı yok.') });
      const g = await jsonOku(req);
      const sc = cerezler(req)[SEF_CEREZI];
      if (sc) store.oturumSil(ozet(sc).toString('hex'));
      if (g.cikis === true) { cerezYaz(res, SEF_CEREZI, '', 0); return json(res, 200, { tamam: true }); }
      const ipAnahtar = `giris:${ipOzeti(req)}`;
      const kod = typeof g.kisi === 'string' ? g.kisi : '';
      // Kişi başı sınır doğru PIN'i de bekletir; ağ sınırı yalnız yanlışı (19 Aralık 2026 kararı, giriş ile aynı)
      if (hataDolu(`giris-kisi:${kod}`, GIRIS_KISI_HATA, GIRIS_PENCERE)) throw new KuralHatasi(__('Bu kişi için çok fazla deneme. 15 dakika sonra yeniden dene ya da mühendislik yöneticisinden PIN’ini yenilemesini iste.'), { durum: 429, kod: 'sinir' });
      const agDolu = hataDolu(ipAnahtar, GIRIS_IP_HATA, GIRIS_PENCERE);
      const k = ana().kisiler.find((x) => x.kod === kod);
      const dogru = await pinDogruMu(kod, g.pin);
      if (dogru && hataDolu(`giris-kisi:${kod}`, GIRIS_KISI_HATA, GIRIS_PENCERE)) throw new KuralHatasi(KISI_SINIRI_ILETI(), { durum: 429, kod: 'sinir' });
      if (!dogru) {
        hataSay(ipAnahtar, GIRIS_PENCERE); hataSay(`giris-kisi:${kod}`, GIRIS_PENCERE);
        if (agDolu) throw new KuralHatasi(__('Bu ağdan çok fazla yanlış deneme yapıldı. Doğru PIN\'le girebilirsin; yanlışlar 15 dakika sayılır.'), { durum: 429, kod: 'sinir' });
        throw new KuralHatasi(__('Kişi ya da PIN yanlış.'), { durum: 401, kod: 'sifre' });
      }
      if (k.pasif || k.rol !== 'sef') throw new KuralHatasi(__('Kişi bazlı bölümleri yalnız mühendislik yöneticisi kendi PIN\'iyle açar.'), { durum: 403, kod: 'yetki' });
      const anahtar = randomBytes(32).toString('base64url');
      const bitis = simdi() + SEF_DAKIKA * 60_000;
      store.oturumEkle(ozet(anahtar).toString('hex'), bitis, SEF_ONEK + k.kod);
      cerezYaz(res, SEF_CEREZI, anahtar, SEF_DAKIKA * 60);
      store.izEkle(simdi(), k.kod, null, 'sef_pin', null);
      return json(res, 200, { kisi: k.kod, bitis });
    }
    // Kişiyi değerlendiren bölümler (hızlı kontrol yapan kişiler, sorumlu başına yük, "gecikme kimde") yalnız şefe (ön test
    // kararı 18 Aralık 2026). GIRIS=kisi'de kimlik oturumdan; ortak girişli kurumda başlıktaki şef ancak kendi PIN'iyle açtığı
    // doğrulamayla; demoda telefonda seçilen kişi X-Nabiz-Kisi başlığıyla (vitrin). Kimlik yoksa kırılım yok.
    // PIN'siz şef özeti kırılımsız 200 ve sefPin:true ile alır (ekran PIN kutusunu gösterir). Eskiden 403 sef_pin dönüyordu:
    // şefin her Özet açılışı konsola "Failed to load resource … 403" yazıyor, ekran aynı isteği kırılımsız yeniden atıyordu;
    // gece yük testinin ajanı bunu "ekranın okuma isteği reddedildi" diye buldu (24 Aralık 2026). Kırılım yine sızmaz.
    if ((path === '/v1/ozet' || path === '/v1/sabah-ozeti') && !yazma) {
      const okuyan = kisiGirisi && kum === 'ana' ? aktor : ana().kisiler.find((k) => k.kod === req.headers['x-nabiz-kisi'] && !k.pasif);
      const sefPin = ortakGiris && okuyan?.rol === 'sef' && sefDogrulamasi(req) !== okuyan.kod;
      const kisiOlcu = okuyan?.rol === 'sef' && !sefPin;
      const govde = path === '/v1/ozet' ? await servis.sirali('ozet', kum, q, { kisiOlcu }) : await servis.sabahOzeti(kum, { kisiOlcu });
      return json(res, 200, sefPin ? { ...govde, sefPin: true } : govde);
    }
    if (path === '/v1/bakim' && !yazma) return json(res, 200, await servis.bakimDurumu());
    if (path === '/v1/olgunluk' && !yazma) return json(res, 200, await servis.sirali('olgunluk', kum));
    // V2
    if (path === '/v1/durus' && yazma) return json(res, 201, servis.durusKaydet(kum, await govde()));
    m = /^\/v1\/durus\/(D-[0-9a-f]{12})(\/bitir)?$/.exec(path);
    if (m && m[2] && yazma) return json(res, 200, servis.durusBitir(kum, m[1], await govde()));
    if (m && !m[2] && !yazma) return json(res, 200, servis.durusDetay(kum, m[1]));
    if (path === '/v1/kayip' && !yazma) return json(res, 200, await servis.kayipAnalizi(kum, q));
    m = /^\/v1\/oee\/([A-Za-z0-9-]{2,20})$/.exec(path);
    if (m && !yazma) return json(res, 200, await servis.ekipmanOee(kum, m[1], q));
    // Excel'de açılan dışa aktarma (formül önlemli CSV; sablonlar/kurum-paketi/node/csv.js)
    if ((path === '/v1/disa/etiketler.csv' || path === '/v1/disa/oee.csv') && !yazma) {
      const etiketMi = path.endsWith('etiketler.csv');
      const ad = `nabiz-${etiketMi ? (globalThis.I18N_DIL() === 'en' ? 'tags' : 'etiketler') : 'oee'}-${istanbulGunu(simdi())}.csv`;
      if (etiketMi) { const d = servis.disaEtiketler(kum, q); return csvAkisi(req, res, ad, d.basliklar, d.parcalar()); }
      const { basliklar, satirlar } = await servis.disaOee(kum, q);
      return csvGonder(res, ad, csv(basliklar, satirlar));
    }
    if (path === '/v1/guvenilirlik' && !yazma) return json(res, 200, await servis.guvenilirlik());
    m = /^\/v1\/a3\/([A-Z0-9]{2,4}-[A-Z0-9]{1,6})$/.exec(path);
    if (m && !yazma) return json(res, 200, await servis.a3(m[1], q));
    // Tanımlar (17 Aralık 2026 kör testi): kontrol listeleri şefçe düzenlenir, Excel'den aktarılır
    if (path === '/v1/tanimlar' && !yazma) return json(res, 200, servis.tanimlar(kum));
    if (path === '/v1/tanimlar/kontrol' && yazma) return json(res, 200, servis.kontrolTanimKaydet(kum, await govde({ sefOzel: true })));
    if (path === '/v1/tanimlar/kontrol/varsayilan' && yazma) return json(res, 200, servis.kontrolTanimVarsayilan(kum, await govde({ sefOzel: true })));
    if (path === '/v1/tanimlar/kontrol/ice' && yazma) return json(res, 200, servis.kontrolCsvIce(kum, await govde({ sefOzel: true })));
    if (path === '/v1/disa/kontrol-listeleri.csv' && !yazma) {
      const { basliklar, satirlar } = servis.disaKontrolListeleri(kum);
      return csvGonder(res, `nabiz-${globalThis.I18N_DIL() === 'en' ? 'checklists' : 'kontrol-listeleri'}.csv`, csv(basliklar, satirlar));
    }
    m = /^\/v1\/etiket\/([^/]+)(\/kapat|\/ata|\/asama|\/foto|\/tur)?$/.exec(path);
    if (m) {
      const [, id, alt] = m;
      if (!alt && !yazma) return json(res, 200, servis.etiketDetay(kum, id));
      // Ortak girişte (GIRIS=site) kimlik telefonda seçilir, doğrulanmaz: "açan kişi kapattı" ya da "şef kapattı" diye onaysız
      // kapanış seçimle taklit edilebiliyordu. Orada şefin kapatması PIN ister (sefOzel), şef dışındaki herkesin kapatması
      // onaya düşer ve onayı yalnız PIN'li şef verir (ek karar 19 Aralık 2026).
      if (alt === '/kapat' && yazma) return json(res, 200, servis.etiketKapat(kum, id, await govde({ sefOzel: true }), { onayZorunlu: ortakGiris }));
      if (alt === '/tur' && yazma) return json(res, 200, servis.etiketTur(kum, id, await govde({ sefOzel: true })));
      if (alt === '/ata' && yazma) return json(res, 200, servis.etiketAta(kum, id, await govde({ sefOzel: true })));
      if (alt === '/asama' && yazma) {
        const g = await govde({ sefOzel: true });
        // Ek karar (19 Aralık 2026): ortak girişte HER onay ve ret şef PIN'i ister. Eskiden yalnız gövdedeki kişi şefse PIN
        // soruluyordu; şef olmayan biri telefonda kendini etiketi açan kişi seçip onay verebiliyordu.
        if (ortakGiris && (g.eylem === 'onayla' || g.eylem === 'reddet')) {
          const sef = sefDogrulamasi(req);
          if (!sef || g.kisi !== sef) {
            throw new KuralHatasi(__('Ortak girişte onayı ve reddi mühendislik yöneticisi verir: telefonda mühendislik yöneticisini seç ve PIN\'ini gir (15 dakika açık kalır), sonra yeniden dene.'), { durum: 403, kod: 'sef_pin' });
          }
        }
        return json(res, 200, servis.etiketAsama(kum, id, g));
      }
      if (alt === '/foto' && yazma) {
        if (!/^image\/jpeg$/i.test(String(req.headers['content-type'] || ''))) throw new KuralHatasi(__('Fotoğraf image/jpeg olarak gönderilmeli.'), { durum: 415 });
        if (aktor) store.izEkle(simdi(), aktor.kod, null, path, id);
        return json(res, 201, servis.fotoKaydet(kum, id, await govdeOku(req, FOTO_SINIRI)));
      }
      if (alt === '/foto' && !yazma) {
        const veri = servis.fotoOku(kum, id);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Cache-Control', 'private, max-age=3600');
        res.setHeader('Content-Disposition', 'inline');
        res.setHeader('Content-Security-Policy', "default-src 'none'");
        return res.end(req.method === 'HEAD' ? undefined : veri);
      }
    }
    return json(res, 404, { hata: __('Bulunamadı.') });
  }

  async function handle(req, res) {
    basliklar(res);
    let url;
    try {
      url = new URL(req.url, 'http://x');
      decodeURIComponent(url.pathname);
    } catch {
      return json(res, 400, { hata: __('Geçersiz adres.') });
    }
    const path = url.pathname;
    try {
      // İzleme (Uptime Kuma vb.): sürüm ve çalışma süresi; süre küçülürse sunucu yeniden başlamıştır. Sürüm GitHub'da zaten açık.
      if (path === '/healthz') return json(res, 200, { ok: true, surum: SURUM, calismaSn: Math.round((simdi() - BASLANGIC) / 1000) });
      if (yukTestiMi(req)) testIstekleri.add(req);
      // Denetim 2026-12-02: girişli kullanıcı kendi oturumuyla sınırlanır. Vardiya başında aynı şirket ağından (tek dış IP)
      // gelen 15 telefon, IP başına sınırı paylaşınca 429 alıyordu. Girişsiz istek (demo, saldırgan) IP başına kalır.
      const oturumCerezi = cerezler(req)[OTURUM_CEREZI];
      const oturumAcik = !!oturumCerezi && /^[A-Za-z0-9_-]{43}$/.test(oturumCerezi) && !!oturum(req);
      const istekAnahtari = oturumAcik ? `istek:oturum:${ozet(oturumCerezi).toString('base64url').slice(0, 22)}` : `istek:${ipOzeti(req)}`;
      // Bellekten sunulan arayüz dosyaları (index.html, app.js, geri-bildirim.js…) istek sınırına girmez: ucuzdur ve her
      // sayfa açılışında birkaç tane birden gelir; sınır API'yi korur. 15 Aralık 2026: geri-bildirim.js eklenince sayfa
      // başına bir istek arttı, 90/dk sınırına yakın çalışan duman testi /v1 isteklerinde 429 aldı.
      const statikDosya = (req.method === 'GET' || req.method === 'HEAD') && dosyalar.has(path === '/' ? '/index.html' : path);
      if (!statikDosya && !sinirla(istekAnahtari, config.dakikalikIstek, 60_000, req)) {
        res.setHeader('Retry-After', '60');
        return json(res, 429, { hata: __('Çok hızlı istek gönderiyorsun. Bir dakika sonra tekrar dene.') });
      }
      if (path === '/mcp' || path.startsWith('/mcp/')) {
        if (!mcp) return json(res, 404, { hata: __('MCP kapısı bu kurulumda kapalı.') });
        if (!mcpYetkili(req, path)) return json(res, 401, { hata: __('Geçerli bir MCP erişim anahtarı gerekli.') });
        if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return json(res, 405, { hata: __('Yöntem desteklenmiyor.') }); }
        return await mcp.handle(req, res, await jsonOku(req));
      }
      if (path.startsWith('/v1/')) return await v1(req, res, path, Object.fromEntries(url.searchParams));
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { hata: __('Yöntem desteklenmiyor.') });
      const dosya = dosyalar.get(path === '/' ? '/index.html' : path);
      if (!dosya) return json(res, 404, { hata: __('Bulunamadı.') });
      res.statusCode = 200;
      res.setHeader('Content-Type', dosya.tur);
      res.setHeader('Cache-Control', dosya.tur.startsWith('text/html') ? 'no-cache' : 'public, max-age=300');
      return statikGonder(req, res, path === '/' ? '/index.html' : path, dosya.icerik);
    } catch (err) {
      if (res.headersSent) return res.end();
      if (err instanceof KuralHatasi) return json(res, err.durum, { hata: err.message, kod: err.kod, ...(err.girisModu ? { girisModu: err.girisModu } : {}), ...(err.ek ?? {}) });
      log(`Beklenmeyen hata: ${err?.stack || err}`);
      return json(res, 500, { hata: __('İstek işlenemedi.') });
    }
  }

  /** Saatlik: süresi dolan alanlar, oturumlar, sayaçlar, bellek pencereleri. */
  function bakim() {
    const an = simdi();
    const silinen = store.kumTemizle(an - config.demoSaat * 3600e3);
    if (silinen) log(`${silinen} deneme alanı silindi.`);
    store.oturumTemizle(an);
    store.oturumAyikla(ana().kisiler); // ayrılış günü geçen kişi (liste okunamasa da)
    store.sayacTemizle(istanbulGunu(an - 2 * 86400e3));
    for (const [k, v] of pencere) if (an - v.bas > v.sure) pencere.delete(k);
    for (const [k, v] of hatalar) if (an - v.bas > v.sure) hatalar.delete(k);
  }

  // İstek dili: arayüz İngilizcede X-Dil: en gönderir; yazma isteği Türkçe çalışır (kayıt tek dilde, ekranda __d())
  // İngilizce demoda kişi adları da İngilizcedir (adlar-en.mjs); kurumda adlar gerçek kişidir, dokunulmaz.
  const adlar = config.mod !== 'kurum' ? adCevirici(evrenAdlari.kisiler) : null;
  return { handle: (req, res) => { adlariSar(req, res, adlar); return dilleCalistir(req, () => handle(req, res)); }, bakim, servis, ornekKaynagi: (fn) => { ornekUret = fn; } };
}

/** <meta name="geri-bildirim"> etiketine kurum ayarını ekler; adres yalnız [A-Za-z0-9.@_+-] (config.js süzer). */
export function geriBildirimMeta(html, gb = {}) {
  const ek = gb.kapali ? ' data-kapali' : gb.adres ? ` data-adres="${String(gb.adres).replace(/[^A-Za-z0-9.@_+-]/g, '')}"` : '';
  return ek ? html.replace(/(<meta name="geri-bildirim"[^>]*?)>/, `$1${ek}>`) : html;
}
