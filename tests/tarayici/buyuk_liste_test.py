"""Büyük kurum ekranları (24 Aralık 2026 denetimi): 432 etikette liste kesildiğini yazar ve devamı gelir (NB-09); hiç bakım
kaydı yokken Bakım ekranı "geciken yok" demez (NB-06). Yanıtlar sunucunun gerçek biçiminde, sayfaya araya girilerek verilir.
Kullanım: python3 tests/tarayici/buyuk_liste_test.py [chrome-yolu] [adres]   (sunucu çalışıyor olmalı: npm run start:dev)"""
import json, sys
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright

chrome = sys.argv[1] if len(sys.argv) > 1 else None
adres = sys.argv[2] if len(sys.argv) > 2 else "http://localhost:8081/"
TOPLAM = 432


def etiket(i):
    return {"id": f"E-{i:012d}", "ekipman": "FL-01", "ekipmanAd": "Forklift 1", "renk": "kirmizi", "durum": "acik", "asama": "acik", "aciklama": f"Sorun {i}",
            "olusturma": "2026-12-20T08:00:00+03:00", "kisi": "K-X", "kisiAd": "Ali Veli", "sorumluAd": None, "hedef": None, "gecikti": False, "gecikmeGun": 0, "erteleme": 0, "ret": 0, "durus": False, "emniyet": False}


def etiket_yanit(yol):
    atla = int(parse_qs(urlparse(yol.request.url).query).get("atla", ["0"])[0])
    # İkinci sayfada bir satır tekrar gelir: arada yeni etiket açılınca sıra kayar
    bas = max(0, atla - 1)
    liste = [etiket(i) for i in range(bas, min(TOPLAM, bas + 200))]
    yol.fulfill(json={"toplam": TOPLAM, "devamiVar": atla + 200 < TOPLAM, "etiketler": liste})


def bakim_yanit(tarihli):
    def ver(yol):
        satir = [{"kod": f"FL-0{i}", "ad": f"Forklift {i}", "tip": "forklift", "tipAd": "Forklift", "sonBakim": None, "sonrakiPlan": None, "kalanGun": None, "gecikmeGun": 0,
                  "bakimdanBeriGun": None, "bakimdanBeriSaat": None, "periyotSaat": None, "onerilenGun": None, "onerilenSaat": None, "durum": "kayit_yok"} for i in (1, 2)]
        yol.fulfill(json={"satirlar": satir, "sayilar": {"gecikti": 0, "oneriyeGore": 0, "yaklasiyor": 0, "kayitYok": 2, "tarihli": tarihli}, "takvim": {"gunler": []}, "sapma": [], "sapmaDonemGun": 90})
    return ver


hatalar = []
with sync_playwright() as p:
    t = p.chromium.launch(executable_path=chrome) if chrome else p.chromium.launch()
    for dil, gosterilen, devam, bilinmiyor, yok in [("tr", "{} / 432 etiket gösteriliyor.", "Devamını göster", "Bakımların gecikip gecikmediği bilinmiyor.", "geciken bakım yok"),
                                                    ("en", "Showing {} of 432 tags.", "Show more", "It is not known whether maintenance is overdue.", "No maintenance overdue")]:
        b = t.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        s = b.new_page()
        s.on("pageerror", lambda e: hatalar.append(str(e)))
        s.route("**/v1/etiket?*", etiket_yanit)
        s.route("**/v1/bakim", bakim_yanit(0))
        s.goto(f"{adres}?lang={dil}#/etiketler?durum=acik")
        s.wait_for_selector("#kisi-penceresi[open]")
        s.keyboard.press("Escape")  # ilk açılışta kim olduğun sorulur; liste için gerekmez
        for n in (200, 399, 432):
            s.wait_for_selector(f"text={gosterilen.format(n)}")
            assert s.locator(".liste > li").count() == n, (n, s.locator(".liste > li").count())
            if n == 200:
                assert s.evaluate("document.documentElement.scrollWidth <= innerWidth"), "telefonda yana taşma"
            if s.get_by_role("button", name=devam, exact=True).count():
                s.get_by_role("button", name=devam, exact=True).click()
        assert s.get_by_role("button", name=devam, exact=True).count() == 0, "liste bitince düğme kalkar"
        s.goto(f"{adres}?lang={dil}#/bakim")
        s.wait_for_selector(f"text={bilinmiyor}")
        assert yok not in s.locator("main").inner_text(), "bakım kaydı yokken 'geciken yok' yazmamalı"
        b.close()
    t.close()
if hatalar:
    print("\n".join(hatalar)); sys.exit(1)
print("Büyük liste ve boş bakım ekranı testi geçti")
