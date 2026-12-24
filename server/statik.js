// Herkese aynı giden arayüz dosyalarını (HTML, betik, stil) sıkıştırıp gönderir. Kurumun ters vekilinde sıkıştırma açık
// olmayabilir; telefonda ilk açılış buna bağlı kalmaz. Her dosya bir kez sıkıştırılır, sonuç bellekte durur.
// API yanıtı BURADAN GEÇMEZ: içinde hem gizli değer hem kullanıcının yazdığı metin olan yanıt sıkıştırılınca boyundan
// gizli değer tahmin edilebilir (BREACH).
import { createHash } from 'node:crypto';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const SIKISIR = /^text\/|javascript|json|svg|xml/;
const EN_AZ = 1024; // daha küçük dosyada sıkıştırmanın kazancı yok

/** İstemcinin kabul ettiği en iyi kodlama: 'br', 'gzip' ya da null. "gzip;q=0" kabul etmiyor demektir. */
export function kodlamaSec(baslik) {
  const kabul = new Map(String(baslik || '').toLowerCase().split(',').map((p) => {
    const [ad, ...ek] = p.split(';').map((x) => x.trim());
    const q = ek.find((e) => e.startsWith('q='));
    return [ad, q ? Number(q.slice(2)) || 0 : 1];
  }));
  return ['br', 'gzip'].find((k) => (kabul.get(k) ?? 0) > 0) ?? null;
}

export function statikSunucu() {
  const bellek = new Map(); // yol → { ham, kaynak, etag, br, gzip }
  function hazirla(yol, icerik) {
    let d = bellek.get(yol);
    if (d && (d.kaynak === icerik || d.ham.equals(Buffer.from(icerik)))) return d;
    const ham = Buffer.isBuffer(icerik) ? icerik : Buffer.from(icerik);
    // Zayıf etiket (W/): düz ve sıkıştırılmış kopya aynı içeriktir, bayt bayt aynı değildir.
    d = { kaynak: icerik, ham, etag: `W/"${createHash('sha256').update(ham).digest('base64url').slice(0, 22)}"` };
    bellek.set(yol, d);
    return d;
  }
  /** Content-Type ve Cache-Control önceden yazılmış olmalı. Tarayıcıdaki kopya güncelse 304 döner. */
  return function gonder(req, res, yol, icerik) {
    const d = hazirla(yol, icerik);
    res.setHeader('ETag', d.etag);
    let govde = d.ham;
    let kodlama = null;
    if (SIKISIR.test(String(res.getHeader('Content-Type'))) && d.ham.length >= EN_AZ) {
      res.setHeader('Vary', 'Accept-Encoding');
      kodlama = kodlamaSec(req.headers['accept-encoding']);
    }
    const eldeki = String(req.headers['if-none-match'] || '').split(',').map((s) => s.trim().replace(/^W\//, ''));
    if (eldeki.includes('*') || eldeki.includes(d.etag.slice(2))) {
      res.statusCode = 304;
      return res.end();
    }
    if (kodlama) {
      govde = d[kodlama] ??= kodlama === 'br'
        ? brotliCompressSync(d.ham, { params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_SIZE_HINT]: d.ham.length } })
        : gzipSync(d.ham, { level: 9 });
      res.setHeader('Content-Encoding', kodlama);
    }
    res.statusCode = 200;
    res.setHeader('Content-Length', govde.length);
    return res.end(req.method === 'HEAD' ? undefined : govde);
  };
}
