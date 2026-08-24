#!/bin/sh
# Interroge la vraie API Node et enregistre ses reponses, pour que le test
# Java travaille sur des donnees produites et non imaginees.
set -e
DIR=$(dirname "$0")
node "$DIR/../../api/server.js" &
API=$!
trap 'kill $API 2>/dev/null || true' EXIT
sleep 1

U1=11111111-1111-4111-8111-111111111111
U2=22222222-2222-4222-8222-222222222222

for U in $U1 $U2; do
  curl -s -X POST http://127.0.0.1:8787/v1/presence \
    -H 'content-type: application/json' \
    -d "{\"uuid\":\"$U\",\"name\":\"Joueur$(echo $U | cut -c1)\",\"version\":\"1.21.1\",\"server\":\"mc.exemple.net\"}" >/dev/null
done

curl -s -X POST http://127.0.0.1:8787/v1/check \
  -H 'content-type: application/json' \
  -d "{\"uuids\":[\"$U1\",\"$U2\"]}" > /tmp/api-users.json

curl -s -X POST http://127.0.0.1:8787/v1/check \
  -H 'content-type: application/json' \
  -d '{"uuids":["99999999-9999-4999-8999-999999999999"]}' > /tmp/api-empty.json

echo "reponses capturees :"
echo "  avec utilisateurs : $(cat /tmp/api-users.json)"
echo "  sans utilisateur  : $(cat /tmp/api-empty.json)"
