#!/usr/bin/env bash
# Kurumun ilk günü, üç servis tek compose'da: kur.sh → tanımlar → PIN → Nabız'dan fren etiketi → Arıza Defteri'nde arıza.
set -euo pipefail
cd "$(dirname "$0")/../kurulum/bakim-seti"
rm -f .env
ARIZA_ADRES=http://localhost:8081/ NABIZ_ADRES=http://localhost:8080/ ARIZA_SURUM=ci NABIZ_SURUM=ci ANALIZ_SURUM=ci bash kur.sh </dev/null
set -a; . ./.env; set +a
A=http://localhost:8081 N=http://localhost:8080
yaz() { curl -fsS -H "Authorization: Bearer $1" -H 'content-type: application/json' -d "$3" "$A$2" >/dev/null; }
yaz "$YONETICI_ANAHTARI" /v1/tanimlar/takvim '{"vardiyalar":[{"bas":"07:00","bit":"15:00"},{"bas":"15:00","bit":"23:00"},{"bas":"23:00","bit":"07:00"}],"calismaGunleri":[0,1,2,3,4,5,6]}'
yaz "$YONETICI_ANAHTARI" /v1/tanimlar/ekipman '{"kayit":{"kod":"FL-01","ad":"Forklift 1","tip":"forklift","bolge":"Sevkiyat","devreye":"2024-01-01"}}'
yaz "$YONETICI_ANAHTARI" /v1/tanimlar/tur '{"kayit":{"kod":"FL-FREN","ad":"Fren tutmuyor","tip":"forklift","kayip":"ariza","uzmanlik":"mekanik","onem":"yuksek"}}'
yaz "$YONETICI_ANAHTARI" /v1/tanimlar/kisi '{"kayitlar":[{"kod":"K-SEF","ad":"Bakım Yöneticisi","rol":"sef","vardiya":1}]}'
docker compose restart nabiz >/dev/null
docker compose up -d --wait >/dev/null
docker compose exec -T nabiz node server/pin.js K-SEF 48291736
CEREZ=$(mktemp)
curl -fsS -c "$CEREZ" -H 'content-type: application/json' -H "Origin: $N" -d '{"kisi":"K-SEF","pin":"48291736"}' "$N/v1/giris" >/dev/null
curl -fsS -b "$CEREZ" "$N/v1/baslangic" | grep -q '"basSaat":-1' || { echo "Vardiya saatleri Nabız'a gelmedi"; exit 1; }
curl -fsS -b "$CEREZ" -H 'content-type: application/json' -H "Origin: $N" -d '{"ekipman":"FL-01","renk":"kirmizi","madde":"fren","tur":"FL-FREN","aciklama":"Fren tutmuyor","kisi":"K-SEF"}' "$N/v1/etiket" >/dev/null
for i in $(seq 1 60); do
  curl -fsS "$A/v1/arizalar?acik=1" | grep -q 'FL-FREN' && { echo "Uçtan uca tamam: Nabız'daki fren etiketi Arıza Defteri'ne düştü."; exit 0; }
  sleep 2
done
echo "Etiket Arıza Defteri'ne düşmedi"; exit 1
