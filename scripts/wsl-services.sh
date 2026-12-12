#!/bin/sh
# Used by `npm run services:wsl` on Windows: waits until Redis, PostgreSQL and
# Elasticsearch inside WSL answer, then keeps WSL awake (WSL shuts down when idle).
echo "Waiting for Redis and PostgreSQL in WSL..."
until redis-cli ping >/dev/null 2>&1 && pg_isready -q -h 127.0.0.1; do sleep 0.5; done
echo "Redis and PostgreSQL are up."

i=0
until curl -s http://127.0.0.1:9200 >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge 120 ]; then
    echo "Elasticsearch did not answer within 60s - search falls back to Postgres until it does."
    break
  fi
  sleep 0.5
done
[ "$i" -lt 120 ] && echo "Elasticsearch is up."

echo "Keep this running while you use the app."
exec sleep infinity
