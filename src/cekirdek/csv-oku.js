// Excel'den kaydedilen CSV'yi okur (içe aktarma). Türkçe Excel ";" ile, İngilizce "," ile ayırır; ayraç başlık satırından
// seçilir. Tırnaklı alan, alan içinde satır sonu ve UTF-8 BOM desteklenir. Döner: satır dizileri (başlık dahil).
export function csvOku(metin) {
  const s = String(metin).replace(/^\uFEFF/, '');
  const ilkSatir = s.split(/\r?\n/, 1)[0] ?? '';
  const ayrac = (ilkSatir.match(/;/g) || []).length >= (ilkSatir.match(/,/g) || []).length ? ';' : ',';
  const satirlar = [];
  let satir = [], alan = '', tirnak = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (tirnak) {
      if (c === '"' && s[i + 1] === '"') { alan += '"'; i++; } else if (c === '"') tirnak = false; else alan += c;
    } else if (c === '"' && alan === '') tirnak = true;
    else if (c === ayrac) { satir.push(alan); alan = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      satir.push(alan); alan = '';
      if (satir.some((x) => x.trim() !== '')) satirlar.push(satir);
      satir = [];
    } else alan += c;
  }
  satir.push(alan);
  if (satir.some((x) => x.trim() !== '')) satirlar.push(satir);
  return satirlar;
}
