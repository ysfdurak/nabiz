# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `docs/` altındaki proje rehberindedir.
Her sürümde ya da doğrulamada güncellenir; `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | 0.1.1 |
| **Son doğrulama** | 2026-12-02 · pilot çıkışı denetimi: üç parça birlikte, operatör/teknisyen/şef görevleri telefonda ve masaüstünde; kapasite (şirket NAT'ında 429) ve kontrast düzeltildi; axe 30 görünümde 0 ihlal; 37 test + tarayıcı duman testi |
| **Test** | `npm test` (kişi PIN, vekalet izi, gönderim kuyruğu) |
| **Demo** | https://nabiz.ysfdurak.com |
| **Yayın** | VPS, Docker Compose + Caddy (ters vekil); elle `docker compose up -d` |
| **Bilinen sınır** | Kişi bazlı giriş (`GIRIS=kisi`) sunucuda henüz açılmadı; açılana kadar ortak giriş geçerli. |
| **Sonraki adım** | Sunucuda `GIRIS=kisi` geçişi ve kişilere PIN tanımlama (kullanıcı). |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.
