# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `docs/` altındaki proje rehberindedir.
Her sürümde ya da doğrulamada güncellenir; `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | 0.2.0 |
| **Son doğrulama** | 2026-12-02 · kıyas: OEE yayımlanmış örnekle aynı; bağlantısız kontrol (tarayıcıda ağ kapatılıp denendi); axe 0 ihlal; 41 test + duman testi (docs/KIYAS.md) |
| **Test** | `npm test` (kişi PIN, vekalet izi, gönderim kuyruğu) |
| **Demo** | https://nabiz.ysfdurak.com |
| **Yayın** | VPS, Docker Compose + Caddy (ters vekil); elle `docker compose up -d` |
| **Bilinen sınır** | Kişi bazlı giriş (`GIRIS=kisi`) sunucuda henüz açılmadı; açılana kadar ortak giriş geçerli. |
| **Sonraki adım** | Sunucuda `GIRIS=kisi` geçişi ve kişilere PIN tanımlama (kullanıcı). |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.
