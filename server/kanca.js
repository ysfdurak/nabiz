// Web kancası: olayları kurumun kendi sistemine (Teams/Power Automate, ERP ara katmanı, iş akışı aracı) bildirir.
// Kaynak: ysfdurak.com/sablonlar/kurum-paketi/node/kanca.js (sürüm 2).
//
// Kapalıdır: KANCA_URL boşsa hiçbir şey gönderilmez. Açıkken her olay bir JSON POST'tur:
//   { "id": "<benzersiz>", "tur": "dof_acildi", "zaman": "2026-12-02T10:00:00.000Z", "proje": "kalkan", "surum": "0.3.0", "veri": {...} }
// Başlıklar: X-Olay (tür), X-Olay-Kimligi (id; alıcı tekrarı bununla eler), X-Imza: sha256=<HMAC-SHA256(KANCA_SIRRI, gövde)>.
// Teslim: 5 sn zaman aşımı; başarısızsa 1, 5, 15, 60 saniye sonra yeniden (toplam 5 deneme), sonra günlüğe yazılır.
// Kalıcı kuyruk (sürüm 2): `depo` (node:sqlite DatabaseSync, kurum veritabanı) verilirse olay önce kanca_kuyruk tablosuna
// yazılır, teslim edilince silinir. Sunucu yeniden başlarsa ya da alıcı saatlerce kapalı kalırsa bekleyenler kaybolmaz:
// açılışta ve 30 sn'de bir vadesi gelenler yeniden denenir. 5 denemeden sonra 1 saatte bir, 24 saat boyunca denenir;
// sonra "olu" işaretlenir (silinmez, `kanca.bekleyen()` ile görülür; 30 gün sonra temizlenir). depo verilmezse eski
// davranış: kuyruk bellektedir. Kişisel veri: veriye yalnız işin gerektirdiği alanlar konur.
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

export function kancaOlustur({ url, sir, proje, surum, depo = null, fetchFn = globalThis.fetch, zamanla = setTimeout, gunluk = console.error, simdi = Date.now }) {
  if (!url) return { acik: false, gonder: () => null, bekleyen: () => [], kapat: () => {} };
  const yolla = async (olay, govde) => {
    const r = await fetchFn(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-olay': olay.tur, 'x-olay-kimligi': olay.id, 'x-imza': imza(sir, govde) },
      body: govde,
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
  };

  if (!depo) {
    // Bellekte kuyruk (sürüm 1 davranışı)
    const dene = async (olay, govde, deneme) => {
      try {
        await yolla(olay, govde);
      } catch (err) {
        if (deneme < BEKLEME_SN.length) {
          const t = zamanla(() => dene(olay, govde, deneme + 1), BEKLEME_SN[deneme] * 1000);
          t?.unref?.();
        } else gunluk(`kanca: ${olay.tur} (${olay.id}) ${BEKLEME_SN.length + 1} denemede gönderilemedi: ${err.message}`);
      }
    };
    return {
      acik: true,
      gonder(tur, veri) {
        const olay = { id: randomUUID(), tur, zaman: new Date(simdi()).toISOString(), proje, surum, veri };
        const govde = JSON.stringify(olay);
        queueMicrotask(() => dene(olay, govde, 0));
        return olay.id;
      },
      bekleyen: () => [],
      kapat: () => {},
    };
  }

  depo.exec(`CREATE TABLE IF NOT EXISTS kanca_kuyruk (
    id TEXT PRIMARY KEY, tur TEXT NOT NULL, govde TEXT NOT NULL, olusma INTEGER NOT NULL,
    deneme INTEGER NOT NULL DEFAULT 0, sonraki INTEGER NOT NULL, son_hata TEXT, olu INTEGER NOT NULL DEFAULT 0)`);
  depo.exec('CREATE INDEX IF NOT EXISTS kanca_kuyruk_vade ON kanca_kuyruk (olu, sonraki)');
  const ekle = depo.prepare('INSERT INTO kanca_kuyruk (id, tur, govde, olusma, sonraki) VALUES (?, ?, ?, ?, ?)');
  const sil = depo.prepare('DELETE FROM kanca_kuyruk WHERE id = ?');
  const ertele = depo.prepare('UPDATE kanca_kuyruk SET deneme = ?, sonraki = ?, son_hata = ?, olu = ? WHERE id = ?');
  const vadeli = depo.prepare('SELECT id, tur, govde, olusma, deneme FROM kanca_kuyruk WHERE olu = 0 AND sonraki <= ? ORDER BY sonraki LIMIT 50');
  const temizle = depo.prepare('DELETE FROM kanca_kuyruk WHERE olu = 1 AND olusma < ?');
  const surende = new Set();

  const dene = async (satir) => {
    if (surende.has(satir.id)) return;
    surende.add(satir.id);
    try {
      await yolla({ id: satir.id, tur: satir.tur }, satir.govde);
      sil.run(satir.id);
    } catch (err) {
      const deneme = satir.deneme + 1;
      const yas = simdi() - satir.olusma;
      const bekle = deneme <= BEKLEME_SN.length ? BEKLEME_SN[deneme - 1] * 1000 : 3_600_000;
      const olu = deneme > BEKLEME_SN.length && yas > 86_400_000 ? 1 : 0;
      ertele.run(deneme, simdi() + bekle, String(err.message).slice(0, 200), olu, satir.id);
      if (olu) gunluk(`kanca: ${satir.tur} (${satir.id}) 24 saatte teslim edilemedi, bırakıldı (kanca_kuyruk'ta duruyor): ${err.message}`);
      else if (deneme <= BEKLEME_SN.length) { const t = zamanla(() => tara(), bekle); t?.unref?.(); }
    } finally {
      surende.delete(satir.id);
    }
  };
  const tara = () => {
    for (const satir of vadeli.all(simdi())) dene(satir);
    temizle.run(simdi() - 30 * 86_400_000);
  };
  // Açılışta bekleyenler (önceki çalışmadan kalanlar) ve 30 sn'de bir vadesi gelenler
  queueMicrotask(tara);
  const dongu = setInterval(tara, 30_000);
  dongu.unref?.();
  return {
    acik: true,
    /** Olayı kalıcı kuyruğa yazar ve hemen döner; isteği yavaşlatmaz. */
    gonder(tur, veri) {
      const olay = { id: randomUUID(), tur, zaman: new Date(simdi()).toISOString(), proje, surum, veri };
      const govde = JSON.stringify(olay);
      ekle.run(olay.id, tur, govde, simdi(), simdi());
      queueMicrotask(() => dene({ id: olay.id, tur, govde, olusma: simdi(), deneme: 0 }));
      return olay.id;
    },
    /** Teslim edilmemiş olaylar (yönetim ekranı ya da denetim için). */
    bekleyen: () => depo.prepare('SELECT id, tur, olusma, deneme, son_hata, olu FROM kanca_kuyruk ORDER BY olusma').all(),
    kapat: () => clearInterval(dongu),
  };
}
