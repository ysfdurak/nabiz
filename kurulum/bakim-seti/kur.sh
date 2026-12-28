#!/usr/bin/env bash
# Bakım seti kurulumu: .env yoksa üretir (anahtarlar rastgele), üç servisi başlatır, birbirine bağlandıklarını dener.
#   bash kur.sh            sorarak kurar
#   ARIZA_ADRES=https://ariza.kurum.local/ NABIZ_ADRES=https://nabiz.kurum.local/ bash kur.sh   sormadan kurar
# Yeniden çalıştırmak güvenlidir: .env varsa dokunmaz.
set -euo pipefail
cd "$(dirname "$0")"
command -v docker >/dev/null || { echo "Docker kurulu değil: https://docs.docker.com/engine/install/" >&2; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "Docker Compose eki yok (docker compose version)." >&2; exit 1; }
adres() { # ad, soru, varsayılan
  local v=${!1:-}
  if [[ -z $v ]]; then read -r -p "$2 [$3]: " v || true; fi
  v=${v:-$3}; [[ $v == */ ]] || v="$v/"
  [[ $v =~ ^https?://[A-Za-z0-9.:-]+/$ ]] || { echo "Adres geçersiz: $v (ör. $3)" >&2; exit 1; }
  printf '%s' "$v"
}
anahtar() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }
if [[ ! -f .env ]]; then
  a=$(adres ARIZA_ADRES "Arıza Defteri adresi" https://ariza.kurum.local/)
  n=$(adres NABIZ_ADRES "Nabız adresi (telefonların açacağı)" https://nabiz.kurum.local/)
  umask 077
  cat > .env <<EOF
# Bakım seti ayarları (kur.sh üretti). Anahtarlar gizlidir; bu dosyayı paylaşmayın.
ARIZA_ADRES=$a
NABIZ_ADRES=$n
# Kurumun saat dilimi (üç servis de bunu kullanır; Nabız Analiz için 0.2.0 ya da sonrası gerekir); boşsa Türkiye.
# Büyük ve küçük harfiyle yazın. Ör. Europe/London
SAAT_DILIMI=${SAAT_DILIMI:-}
ARIZA_KAPI=${ARIZA_KAPI:-8081}
NABIZ_KAPI=${NABIZ_KAPI:-8080}
ARIZA_SURUM=${ARIZA_SURUM:-latest}
NABIZ_SURUM=${NABIZ_SURUM:-latest}
ANALIZ_SURUM=${ANALIZ_SURUM:-latest}
# Tanımlar ekranı, geçmiş kayıt alma, kayıt düzeltme ve iptal
YONETICI_ANAHTARI=$(anahtar)
# Nabız'ın arıza yazması ve WMS'in iş adedi göndermesi (POST /v1/uretim)
NABIZ_ANAHTARI=$(anahtar)
WMS_ANAHTARI=$(anahtar)
# Mühendislik yöneticisinin sabah özeti (ntfy uyumlu adres; boşsa gönderilmez)
BILDIRIM_URL=
EOF
  echo ".env üretildi."
fi
docker compose up -d --wait
# Bağlantı denemesi: Nabız kabının içinden öteki iki servise
docker compose exec -T nabiz node -e '
const bak = async (ad, yol) => { const r = await fetch(yol, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(ad + " " + r.status); console.log("  " + ad + ": bağlı"); };
(async () => { await bak("Arıza Defteri", process.env.ARIZA_DEFTERI_URL + "/v1/ana-veriler"); await bak("Nabız Analiz", process.env.ANALIZ_URL + "/healthz"); })().catch((e) => { console.error("  Bağlanamadı: " + e.message); process.exit(1); });'
set -a; . ./.env; set +a
cat <<EOF

Kurulum hazır.
1. Önüne HTTPS koyun: ${ARIZA_ADRES} → 127.0.0.1:${ARIZA_KAPI}, ${NABIZ_ADRES} → 127.0.0.1:${NABIZ_KAPI} (örnek: KURULUM.md)
2. ${ARIZA_ADRES}tanimlar.html açın, yönetici anahtarını girin (.env → YONETICI_ANAHTARI): vardiya, ekipman, arıza türü, kişi.
3. Mühendislik yöneticisinin PIN'i:  docker compose restart nabiz && docker compose exec nabiz node server/pin.js <kişi kodu>
EOF
