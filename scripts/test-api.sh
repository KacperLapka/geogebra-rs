#!/usr/bin/env bash
set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.yml}"
DB_URL="postgres://myuser:mysecretpassword@localhost:5432/mydb"
BASE_URL="http://127.0.0.1:3000"
SERVER_PID=""
SERVER_LOG="$(mktemp)"

cleanup() {
  local exit_code=$?
  set +e

  if [[ -n "$SERVER_PID" ]] && kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "-> Zatrzymywanie serwera (PID: $SERVER_PID)..."
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi

  if docker ps -q -f "name=^my_postgres$" >/dev/null 2>&1 && [[ -n "$(docker ps -q -f "name=^my_postgres$")" ]]; then
    echo "-> Czyszczenie tabeli 'workspaces' w bazie mydb..."
    docker exec my_postgres psql -U myuser -d mydb -c "TRUNCATE TABLE workspaces;" >/dev/null 2>&1 || true
  fi

  if [[ "$exit_code" -ne 0 && -s "$SERVER_LOG" ]]; then
    echo ""
    echo "=== Logi serwera (błąd $exit_code) ==="
    cat "$SERVER_LOG"
    echo "======================================"
  fi
  rm -f "$SERVER_LOG"

  echo "-> Zatrzymywanie i usuwanie środowiska Docker Compose ($COMPOSE_FILE)..."
  docker compose -f "$COMPOSE_FILE" down -v >/dev/null 2>&1 || true

  exit "$exit_code"
}
trap cleanup EXIT

create_ws() {
  local label="$1"
  local payload="$2"
  local resp code body slug

  resp=$(curl -s -w "\n%{http_code}" -X POST "$BASE_URL/api/workspaces" \
    -H "Content-Type: application/json" \
    -d "$payload")
  code=$(echo "$resp" | tail -n1)
  body=$(echo "$resp" | sed '$d')

  if [[ "$code" != "201" ]]; then
    echo "BŁĄD POST ($label): oczekiwano 201, otrzymano $code. Odpowiedź: $body" >&2
    exit 1
  fi

  slug=$(echo "$body" | sed -n 's/.*"slug"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')
  if [[ -z "$slug" ]]; then
    echo "BŁĄD POST ($label): brak pola 'slug' w odpowiedzi: $body" >&2
    exit 1
  fi

  echo "   [POST 201] '$label' -> slug: $slug" >&2
  printf '%s' "$slug"
}

assert_ws_get() {
  local label="$1"
  local slug="$2"
  local expected_snippet="$3"
  local resp code body

  resp=$(curl -s -w "\n%{http_code}" "$BASE_URL/api/workspaces/$slug")
  code=$(echo "$resp" | tail -n1)
  body=$(echo "$resp" | sed '$d')

  if [[ "$code" != "200" ]]; then
    echo "BŁĄD GET ($label, slug=$slug): oczekiwano 200, otrzymano $code. Odpowiedź: $body" >&2
    exit 1
  fi
  if ! echo "$body" | grep -qF "$expected_snippet"; then
    echo "BŁĄD GET ($label, slug=$slug): brak '$expected_snippet' w odpowiedzi: $body" >&2
    exit 1
  fi
  echo "   [GET 200]  '$label' (slug=$slug) -> $body"
}

echo "1. Uruchamianie PostgreSQL w Docker Compose (plik: $COMPOSE_FILE)..."
docker compose -f "$COMPOSE_FILE" up -d

echo "2. Oczekiwanie na gotowość PostgreSQL (my_postgres -> baza mydb)..."
db_ready=0
for i in $(seq 1 30); do
  if docker exec my_postgres pg_isready -U myuser -d mydb >/dev/null 2>&1; then
    echo "   PostgreSQL gotowy po ${i}s."
    db_ready=1
    break
  fi
  echo "   Próba $i/30: czekam na PostgreSQL..."
  sleep 1
done

if [[ "$db_ready" -ne 1 ]]; then
  echo "BŁĄD: PostgreSQL nie uruchomił się w ciągu 30s." >&2
  docker logs my_postgres 2>&1 || true
  exit 1
fi

echo "3. Budowanie pakietu 'api' i uruchamianie serwera..."
cargo build -p api
DATABASE_URL="$DB_URL" ./target/debug/api >"$SERVER_LOG" 2>&1 &
SERVER_PID=$!
echo "   Serwer uruchomiony (PID: $SERVER_PID), logi: $SERVER_LOG"

server_ready=0
last_code="brak"
for _ in $(seq 1 30); do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "BŁĄD: Proces serwera zakończył się przedwcześnie." >&2
    exit 1
  fi
  last_code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE_URL/api/workspaces/nonexistent" || echo "curl_err")
  if [[ "$last_code" == "404" ]]; then
    echo "   Serwer gotowy na $BASE_URL."
    server_ready=1
    break
  fi
  sleep 0.5
done

if [[ "$server_ready" -ne 1 ]]; then
  echo "BŁĄD: Serwer nie osiągnął gotowości (ostatni status: $last_code)." >&2
  exit 1
fi

echo "4. Tworzenie wielu danych w jednej bazie 'mydb'..."
SLUG_1=$(create_ws "ws_1" '{"name":"projekt-alfa","version":1,"items":[1,2,3]}')
SLUG_2=$(create_ws "ws_2" '{"name":"projekt-beta","version":2,"active":true}')
SLUG_3=$(create_ws "ws_3" '{"name":"projekt-gamma","version":3,"tags":["math","plot"]}')
SLUG_4=$(create_ws "ws_4" '{"name":"projekt-delta","version":4,"nested":{"x":10,"y":-5}}')

echo "5. Pobieranie utworzonych danych w mieszanej kolejności..."
assert_ws_get "ws_3" "$SLUG_3" '"name":"projekt-gamma"'
assert_ws_get "ws_1" "$SLUG_1" '"name":"projekt-alfa"'
assert_ws_get "ws_4" "$SLUG_4" '"version":4'
assert_ws_get "ws_2" "$SLUG_2" '"name":"projekt-beta"'
assert_ws_get "ws_1 ponownie" "$SLUG_1" '"items":[1,2,3]'

echo "6. Testy błędnych wejść (400 / 404)..."
BAD_CODE=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/api/workspaces" \
  -H "Content-Type: application/json" \
  -d '["tablica"]')
if [[ "$BAD_CODE" != "400" ]]; then
  echo "BŁĄD: oczekiwano 400 dla tablicy JSON, otrzymano $BAD_CODE" >&2
  exit 1
fi
echo "   [POST 400] Tablica JSON odrzucona."

INVALID_SLUG_CODE=$(curl -s -o /dev/null -w "%{http_code}" "$BASE_URL/api/workspaces/zly_slug!")
if [[ "$INVALID_SLUG_CODE" != "404" ]]; then
  echo "BŁĄD: oczekiwano 404 dla niepoprawnego sluga, otrzymano $INVALID_SLUG_CODE" >&2
  exit 1
fi
echo "   [GET 404]  Niepoprawny slug zwrócił 404."

MISSING_VALID_SLUG_CODE=$(curl -s -o /dev/null -w "%{http_code}" "$BASE_URL/api/workspaces/AbCd_1-9")
if [[ "$MISSING_VALID_SLUG_CODE" != "404" ]]; then
  echo "BŁĄD: oczekiwano 404 dla nieistniejącego poprawnego sluga, otrzymano $MISSING_VALID_SLUG_CODE" >&2
  exit 1
fi
echo "   [GET 404]  Nieistniejący poprawny slug (AbCd_1-9) zwrócił 404."

echo "7. Sprzątanie danych testowych przed zamknięciem..."
docker exec my_postgres psql -U myuser -d mydb -c "TRUNCATE TABLE workspaces;" >/dev/null
REMAINING_ROWS=$(docker exec my_postgres psql -U myuser -d mydb -t -A -c "SELECT count(*) FROM workspaces;")
echo "   Liczba wierszy w 'workspaces' po TRUNCATE: $REMAINING_ROWS"

echo ""
echo "Wszystkie testy przeszły pomyślnie w ${SECONDS}s!"
