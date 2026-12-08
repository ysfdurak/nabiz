# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `docs/` altındaki proje rehberindedir.
Her sürümde ya da doğrulamada güncellenir; `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | 0.3.0 (canlıda 0.2.0; pilot bitince yayınlanır) |
| **Son doğrulama** | 2026-12-08 · kişi seçici önce rol (3 seçenek), sonra o rolün kişileri ('Rol değiştir' ile geri): ilk ekranda 41 seçenek yerine 3; Bakım ekranı Arıza Defteri ya da Nabız Analiz'e ulaşamazsa eksik bölümün nedenini söylüyor (yerelde analiz kapalıyken denendi); 0.3.0 ile birlikte yayınlanır (pilot 16 Aralık'tan sonra) · önceki: 2026-12-04 · kullanıcı gibi deneyen ajan bulguları düzeltildi (Türkçe bağlantı iletisi, kalıcı hata bildirimi), ajan 0 bulgu · önceki: kurum paketi: Excel'e aktarma (etiketler, OEE), web kancası, yedek ve 0.2.0 → 0.3.0 geçiş testi; yük testi 500 kullanıcı (Arıza Defteri ve Analiz ile) p95 7 ms, 151/ |
| **Test** | `npm test` (kişi PIN, vekalet izi, gönderim kuyruğu) |
| **Demo** | https://nabiz.ysfdurak.com |
| **Yayın** | VPS, Docker Compose + Caddy (ters vekil); elle `docker compose up -d` |
| **Bilinen sınır** | Kişi bazlı giriş (`GIRIS=kisi`) sunucuda henüz açılmadı; açılana kadar ortak giriş geçerli. |
| **Sonraki adım** | 0.3.0'ı pilot bitince (16 Aralık) Arıza Defteri 0.3.0 ile birlikte yayına al; sunucuda `GIRIS=kisi` geçişi ve PIN tanımlama (kullanıcı). |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.
