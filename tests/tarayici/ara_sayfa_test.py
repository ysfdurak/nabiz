"""Araya giren giriş ya da vekil sayfası 200 durumuyla HTML dönerse (1 Ocak 2027) bekleyen kontrol telefondan silinmez, duruş
"kaydedildi" denmez; ağ düzelince kontrol gider.
Kullanım: python3 tests/tarayici/ara_sayfa_test.py [chrome-yolu] [adres]   (demo kipinde çalışan sunucu)"""
import sys
from playwright.sync_api import sync_playwright

chrome = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] else None
adres = sys.argv[2] if len(sys.argv) > 2 else "http://localhost:8081/"
KUYRUK = "() => JSON.parse(localStorage.getItem('nabiz_bekleyen_kontrol') || '[]').length"
GIDEN = "async () => (await (await fetch('/v1/ekipman/FL-07')).json()).sonKontroller.map((k) => k.bitis).sort().at(-1) ?? ''"
kip = ["html"]


def araya(yol):
    if yol.request.method == "POST" and kip[0] == "html":
        return yol.fulfill(status=200, content_type="text/html", body="<html>Ağa giriş yapın</html>")
    return yol.fallback()


with sync_playwright() as p:
    t = p.chromium.launch(args=["--no-proxy-server"], **({"executable_path": chrome} if chrome else {}))
    for dil, saklandi, beklenmeyen in [("tr", "telefonda saklandı", "beklenmeyen bir yanıt"), ("en", "saved on the phone", "unexpected reply")]:
        kip[0] = "html"
        b = t.new_context(viewport={"width": 390, "height": 844})
        b.set_default_timeout(15000)
        s = b.new_page()
        s.on("pageerror", lambda e: (_ for _ in ()).throw(AssertionError(f"sayfa hatası: {e}")))
        s.goto(f"{adres}?lang={dil}")
        s.wait_for_selector("#kisi-penceresi[open]")
        s.evaluate("() => localStorage.setItem('nabiz_kisi', 'K-MKAYA')")
        once = s.evaluate(GIDEN)
        s.route("**/v1/**", araya)
        s.goto("about:blank")
        s.goto(f"{adres}#/kontrol/FL-07")
        s.wait_for_selector("button.tamam")
        for d in s.locator("button.tamam").all():
            d.click()
        s.locator("main button").last.click()
        s.wait_for_selector(f"h1:has-text('{saklandi}')")
        assert s.evaluate(KUYRUK) == 1, "kontrol telefonda beklemeli"
        # Uygulama yeniden açılınca kuyruk gönderilmeye çalışılır: araya giren sayfa "gönderildi" saydırmaz
        s.goto("about:blank")
        with s.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/v1/kontrol")):
            s.goto(f"{adres}#/durus/FL-07")
        s.wait_for_timeout(500)
        assert s.evaluate(KUYRUK) == 1, "araya giren sayfada bekleyen kontrol silindi"
        assert s.evaluate(GIDEN) == once
        s.locator("#tur").first.select_option(index=1)
        s.fill("#sure", "25")
        s.locator("main form button[type=submit]").click()
        s.wait_for_selector("#bildirim.hata")
        assert beklenmeyen in s.inner_text("#bildirim"), s.inner_text("#bildirim")
        kip[0] = "ac"
        s.evaluate("() => kuyruguGonder()")
        s.wait_for_function("() => JSON.parse(localStorage.getItem('nabiz_bekleyen_kontrol') || '[]').length === 0")
        assert s.evaluate(GIDEN) > once, f"ağ düzelince kontrol gider: {s.inner_text('#bildirim')}"
        b.close()
    t.close()
print("Araya giren sayfa testi geçti.")
