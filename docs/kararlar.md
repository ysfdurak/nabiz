# Nabız · Kararlar

Tarihli karar kaydı: ne kararlaştırıldı, neden, hangi seçenekler neden seçilmedi, sonucu ne oldu. En yeni üstte.

## 2026-12-15 · Kurum kiti MOD=kurum, sürüm 0.3.1, hatalı v0.3.0 silindi

**Sorun:** v0.3.0 kurum kiti `MOD=demo` ile çıkmıştı. Demo kipinde kurum alanı ("ana") her gün örnek veriyle baştan
yazılır (`server/index.js` → `vitrin()`); kılavuzu izleyen bir kurumun verisi silinirdi. Kök neden ortak kit üreticisindeydi
(ysfdurak.com `araclar/kurulum/sunucu_kit_uret.py`, hata defteri kaydı).

**Karar:** Kit `MOD=kurum` ve `GIRIS=kisi` ile üretilir; duman testi `MOD=kurum` ile koşar (#39). Ortak iş akışı aynı
sürümü ikinci kez yayımlamadığı için sürüm 0.3.1'e yükseltildi (#42) ve kit yeniden yayımlandı. Hatalı v0.3.0 Release'i
ve etiketi silindi.

**Seçilmeyen:** v0.3.0'ı silmek yerine Release notuna uyarı eklemek. İndirilebilir hatalı kit kalırdı; İvme'deki hatalı
v1.0.0 için de silme seçilmişti.

**Sonuç:** v0.3.1 Release'indeki kitte `MOD=kurum`, `GIRIS=kisi`; kit ayarlarıyla yerelde `mod: kurum` açılıyor. Canlı
portföy sunucusu etkilenmedi.
