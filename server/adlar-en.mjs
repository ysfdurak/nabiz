// İngilizce demoda kişi adları (kullanıcı kararı, 23 Aralık 2026): "Kaan Aydemir" → "Owen Carter". Kaynak: ysfdurak.com/sablonlar/evren/adlar-en.mjs
// Kopya elle değişmez (tara.py → kopya-sapma). Python eşi: adlar_en.py.
//
// Kayıt Türkçe adla durur; ad yalnız yanıt giderken İngilizceye, istek gelirken Türkçeye çevrilir. Böylece dil düğmesi aynı
// demo alanında çalışır ve veri iki dilde iki kez üretilmez. YALNIZ demoda açılır: kurumda "Ayşe Karaca" gerçek bir çalışandır.

const kacis = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function degistirici(ciftler) {
  const sozluk = new Map(ciftler);
  const desen = new RegExp(`(?<![\\p{L}])(?:${[...sozluk.keys()].sort((a, b) => b.length - a.length).map(kacis).join('|')})(?![\\p{L}])`, 'gu');
  return (metin) => String(metin).replace(desen, (ad) => sozluk.get(ad));
}

/** @param {{ad: string, ad_en: string}[]} kisiler evren.json › kisiler. Dönen: { en(metin), tr(metin) } */
export function adCevirici(kisiler) {
  const c = kisiler.filter((k) => k.ad && k.ad_en && k.ad !== k.ad_en).map((k) => [k.ad, k.ad_en]);
  return { en: degistirici(c), tr: degistirici(c.map(([a, b]) => [b, a])) };
}

/** İstek İngilizce mi: X-Dil başlığı ya da ?lang=en (yazma isteği de; kayıt dili bundan etkilenmez) */
const ingilizceMi = (req) => String(req.headers['x-dil'] || '').toLowerCase().startsWith('en') || /[?&]lang=en\b/.test(req.url || '');

/**
 * Node isteğini sarar: JSON ve CSV yanıtındaki adlar İngilizce gider; adresteki sorgu Türkçeye döner. Gövdeyi okuyan yer
 * JSON.parse'tan önce req.adlarTr(metin) çağırır (yoksa metin aynen kullanılır).
 */
export function adlariSar(req, res, cevirici) {
  if (!cevirici || !ingilizceMi(req)) return;
  req.adlarTr = cevirici.tr;
  const s = (req.url || '').indexOf('?');
  if (s >= 0) {
    const q = new URLSearchParams(req.url.slice(s + 1));
    let degisti = false;
    for (const [a, d] of [...q]) { const t = cevirici.tr(d); if (t !== d) { q.set(a, t); degisti = true; } }
    if (degisti) req.url = `${req.url.slice(0, s)}?${q}`;
  }
  let tur = '';
  const { writeHead, end } = res;
  res.writeHead = function (durum, ...k) {
    const b = k.find((x) => x && typeof x === 'object');
    for (const [a, d] of Object.entries(b || {})) if (a.toLowerCase() === 'content-type') tur = String(d);
    return writeHead.call(this, durum, ...k);
  };
  res.end = function (govde, ...k) {
    const t = tur || String(res.getHeader('content-type') || '');
    if (typeof govde === 'string' && /json|csv/.test(t)) govde = cevirici.en(govde);
    return end.call(this, govde, ...k);
  };
}
