// Web kancası: olayları kurumun kendi sistemine (Teams/Power Automate, ERP ara katmanı, iş akışı aracı) bildirir.
// Kaynak: ysfdurak.com/sablonlar/kurum-paketi/node/kanca.js (sürüm 1).
//
// Kapalıdır: KANCA_URL boşsa hiçbir şey gönderilmez. Açıkken her olay bir JSON POST'tur:
//   { "id": "<benzersiz>", "tur": "dof_acildi", "zaman": "2026-12-02T10:00:00.000Z", "proje": "kalkan", "surum": "0.3.0", "veri": {...} }
// Başlıklar: X-Olay (tür), X-Olay-Kimligi (id; alıcı tekrarı bununla eler), X-Imza: sha256=<HMAC-SHA256(KANCA_SIRRI, gövde)>.
// Teslim: 5 sn zaman aşımı; başarısızsa 1, 5, 15, 60 saniye sonra yeniden (toplam 5 deneme), sonra günlüğe yazılır.
// Kuyruk bellektedir: sunucu yeniden başlarsa bekleyen olay kaybolur. Kayıp kabul edilemiyorsa alıcı, olayları
// dışa aktarma (CSV) ya da API ile ayrıca eşitlemelidir. Kişisel veri: veriye yalnız işin gerektirdiği alanlar konur.
import { createHmac, randomUUID } from 'node:crypto';

const BEKLEME_SN = [1, 5, 15, 60];

export function kancaAyari(env, onek = '') {
  const url = String(env[`${onek}KANCA_URL`] || '').trim();
  const sir = String(env[`${onek}KANCA_SIRRI`] || '').trim();
  const hatalar = [];
  if (url) {
    let u;
    try { u = new URL(url); } catch { hatalar.push(`${onek}KANCA_URL geçerli bir adres değil.`); }
    if (u && u.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) hatalar.push(`${onek}KANCA_URL https olmalı (yalnız yerel denemede http).`);
    if (sir.length < 32) hatalar.push(`${onek}KANCA_SIRRI en az 32 karakter olmalı (openssl rand -hex 32).`);
  }
  return { url: url || null, sir, hatalar };
}

export function imza(sir, govde) {
  return 'sha256=' + createHmac('sha256', sir).update(govde).digest('hex');
}

export function kancaOlustur({ url, sir, proje, surum, fetchFn = globalThis.fetch, zamanla = setTimeout, gunluk = console.error }) {
  if (!url) return { acik: false, gonder: () => null };
  const dene = async (olay, govde, deneme) => {
    try {
      const r = await fetchFn(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-olay': olay.tur, 'x-olay-kimligi': olay.id, 'x-imza': imza(sir, govde) },
        body: govde,
        signal: AbortSignal.timeout(5000),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    } catch (err) {
      if (deneme < BEKLEME_SN.length) {
        const t = zamanla(() => dene(olay, govde, deneme + 1), BEKLEME_SN[deneme] * 1000);
        t?.unref?.();
      } else gunluk(`kanca: ${olay.tur} (${olay.id}) ${BEKLEME_SN.length + 1} denemede gönderilemedi: ${err.message}`);
    }
  };
  return {
    acik: true,
    /** Olayı sıraya koyar ve hemen döner; isteği yavaşlatmaz. */
    gonder(tur, veri) {
      const olay = { id: randomUUID(), tur, zaman: new Date().toISOString(), proje, surum, veri };
      const govde = JSON.stringify(olay);
      queueMicrotask(() => dene(olay, govde, 0));
      return olay.id;
    },
  };
}
