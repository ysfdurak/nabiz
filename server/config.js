// Ayarlar: hepsi ortam değişkeninden (.env.example). Hatalar toplu döner; sunucu eksik ayarla başlamaz.
import { saatDilimiKur } from '../src/cekirdek/saat-dilimi.js';
import { dirname, join, resolve } from 'node:path';
import { kancaAyari } from './kanca.js';
import { fileURLToPath } from 'node:url';

export const kok = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sayi = (v, varsayilan, alt, ust) => Math.min(ust, Math.max(alt, Number.isFinite(Number(v)) && v !== '' && v != null ? Math.round(Number(v)) : varsayilan));
const anahtarlar = (deger, ad, errors) => {
  const l = String(deger || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (l.some((a) => a.length < 32 || !/^[A-Za-z0-9_-]+$/.test(a))) errors.push(`${ad}: her anahtar en az 32 karakter, yalnız harf, rakam, tire, alt çizgi (üretmek için: openssl rand -hex 32).`);
  return l;
};
const adres = (v, ad, errors) => {
  const t = String(v || '').trim();
  if (!t) return null;
  try { const u = new URL(t); if (!/^https?:$/.test(u.protocol)) throw new Error(); return t; } catch { errors.push(`${ad} geçerli bir http(s) adresi olmalı.`); return null; }
};

/**
 * Sunucu açılırken ek denetim: kurumda ekipman, kişi ve arıza türleri yalnız Arıza Defteri'nden gelir. Adres yokken Nabız
 * hayali şirketin 18 ekipmanı ve 23 kişisiyle açılıyordu; kurumun kendi listesini girecek yeri yoktu (NB-08, 24 Aralık 2026).
 */
export const acilisHatalari = (config) => [...config.errors, ...(config.mod === 'kurum' && !config.arizaUrl
  ? ['MOD=kurum için ARIZA_DEFTERI_URL gerekli: ekipman, kişi ve arıza türleri Arıza Defteri\'nde tanımlanır. Üçünü birlikte kurmak için kurulum/bakim-seti (kurulum/KURULUM.md).'] : [])];

export function loadConfig(env = process.env) {
  const errors = [];
  if (!saatDilimiKur(env.NABIZ_SAAT_DILIMI)) errors.push(`NABIZ_SAAT_DILIMI tanınmadı: ${env.NABIZ_SAAT_DILIMI}. Kıta/Şehir biçiminde yazın, ör. Europe/London.`);
  let appUrl = String(env.APP_URL || 'http://localhost:8080/').trim();
  if (!appUrl.endsWith('/')) appUrl += '/';
  try { new URL(appUrl); } catch { errors.push('APP_URL geçerli bir adres olmalı (ör. https://nabiz.ysfdurak.com/).'); }

  // Kip açıkça yazılır (26 Aralık 2026): eskiden MOD yoksa demo açılırdı; elle kurulumda unutulan ayar uygulamayı girişsiz
  // açardı (15 Aralık'ta kurum kiti de aynı yoldan demo açmıştı). Artık ayarsız başlamaz; öteki denetimler eskisi gibi hesaplanır.
  if (env.MOD !== 'demo' && env.MOD !== 'kurum') {
    errors.push('MOD yazılmamış. Örnek veriyle denemek için: npm run demo (ya da MOD=demo). Kurum kurulumu için: MOD=kurum. Ayar unutulunca uygulama girişsiz açılmasın diye varsayılan yok.');
  }
  const mod = env.MOD === 'kurum' ? 'kurum' : 'demo';
  // GIRIS=kisi: herkes kendi kişi kodu + PIN'iyle girer, kayıtlar oturumdaki kişiye bağlanır (önerilen).
  // GIRIS=site (eski davranış): tek site şifresi, kişi tarayıcıda seçilir; herkes herkes adına kayıt açabilir.
  // Kurum kipinde varsayılan kisi (19 Aralık 2026 kararı); demoda site (giriş yok, ziyaretçi alanı).
  const siteSifresi = String(env.SITE_SIFRESI || '');
  if (env.GIRIS && !['kisi', 'site'].includes(env.GIRIS)) errors.push('GIRIS kisi ya da site olmalı.');
  const girisModu = env.GIRIS === 'kisi' || env.GIRIS === 'site' ? env.GIRIS : mod === 'kurum' ? 'kisi' : 'site';
  // Eski kurum kurulumu (varsayılan site iken) SITE_SIFRESI ile çalışıyordu: sessizce kişi girişine geçip PIN'i olmayan
  // herkesi dışarıda bırakmasın, seçimi söylesin.
  if (mod === 'kurum' && !env.GIRIS && siteSifresi) errors.push('MOD=kurum için varsayılan giriş artık GIRIS=kisi (kişi kodu + PIN). SITE_SIFRESI ile ortak girişe devam etmek için .env\'e GIRIS=site yaz; kişi girişine geçmek için SITE_SIFRESI\'ni sil ve PIN tanımla (docs/SUNUCU_KURULUMU.md).');
  if (mod === 'kurum' && girisModu === 'site' && siteSifresi.length < 12) errors.push('MOD=kurum ve GIRIS=site için SITE_SIFRESI en az 12 karakter olmalı (herkesçe bilinen parola yalnız demoda olmaz). Önerilen: GIRIS=kisi.');
  if (siteSifresi && siteSifresi.length < 12) errors.push('SITE_SIFRESI en az 12 karakter olmalı.');

  const mcpEnabled = env.MCP_ENABLED === 'true';
  const mcpAnahtarlari = anahtarlar(env.MCP_ANAHTARLARI, 'MCP_ANAHTARLARI', errors);
  if (mcpEnabled && !mcpAnahtarlari.length) errors.push('MCP_ENABLED=true için MCP_ANAHTARLARI gerekli.');

  const dataDir = resolve(env.DATA_DIR || join(kok, 'tmp', 'data'));

  // Şefe sabah özeti (ntfy.sh ya da düz metin kabul eden başka bir webhook). Boşsa gönderilmez, yalnız Özet'te görünür.
  const bildirimUrl = String(env.BILDIRIM_URL || '').trim() || null;
  if (bildirimUrl && !/^https:\/\/\S+$/.test(bildirimUrl)) errors.push('BILDIRIM_URL https:// ile başlayan bir adres olmalı (ör. https://ntfy.sh/gizli-konu-adi).');
  const sabahSaati = String(env.SABAH_OZETI_SAATI || '07:30').trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(sabahSaati)) errors.push('SABAH_OZETI_SAATI SS:DD biçiminde olmalı (ör. 07:30).');

  const yukTestiAnahtari = String(env.YUK_TESTI_ANAHTARI || '').trim() || null;
  if (yukTestiAnahtari && !/^[A-Za-z0-9_-]{32,128}$/.test(yukTestiAnahtari)) errors.push('YUK_TESTI_ANAHTARI: en az 32 harf/rakam/tire olmalı (üretmek için: openssl rand -hex 32).');
  // Web kancası: olaylar kurumun kendi sistemine (Teams/Power Automate, ERP ara katmanı) imzalı JSON olarak gider. Boşsa kapalı.
  const kanca = kancaAyari(env);
  errors.push(...kanca.hatalar);
  return {
    errors,
    appUrl,
    guvenliCerez: appUrl.startsWith('https://'),
    port: sayi(env.PORT, 8080, 1, 65535),
    host: env.HOST || '0.0.0.0',
    dataDir,
    dbFile: join(dataDir, 'nabiz.db'),
    webDir: join(kok, 'web'),
    // Kurum kurulumunda "Geri bildirim ver" (ağ isteği yok): kurumun adresine yönlendirir ya da kapatır (.env.example).
    geriBildirim: { adres: String(env.NABIZ_GERI_BILDIRIM_ADRES || '').trim().replace(/[^A-Za-z0-9.@_+-]/g, ''), kapali: env.NABIZ_GERI_BILDIRIM === 'kapali' },
    mod,
    girisModu,
    siteSifresi,
    oturumSaat: sayi(env.OTURUM_SAAT, 12, 1, 72),
    demoSaat: sayi(env.DEMO_SAAT, 72, 1, 720),
    demoAzamiAlan: sayi(env.DEMO_AZAMI_ALAN, 300, 1, 10000),
    // Geçici yük testi anahtarı: X-Yuk-Testi başlığıyla gelen istekler hız ve alan sınırlarına girmez. Test bitince silinmeli.
    yukTestiAnahtari,
    kanca: { url: kanca.url, sir: kanca.sir },
    ipGunlukAlan: sayi(env.IP_GUNLUK_ALAN, 10, 1, 1000),
    dakikalikIstek: sayi(env.DAKIKALIK_ISTEK, 90, 5, 1000),
    arizaUrl: adres(env.ARIZA_DEFTERI_URL, 'ARIZA_DEFTERI_URL', errors),
    arizaAnahtari: String(env.ARIZA_YAZMA_ANAHTARI || '').trim() || null,
    analizUrl: adres(env.ANALIZ_URL, 'ANALIZ_URL', errors),
    bildirimUrl,
    sabahSaati,
    mcpEnabled,
    mcpAnahtarlari,
  };
}
