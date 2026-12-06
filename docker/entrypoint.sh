#!/bin/sh
set -e


# Segredo de sessao aleatorio na primeira subida, persistido no volume; nunca vai para o git
if [ -z "${HOOKLINE_SESSION_SECRET:-}" ]; then
    SECRET_FILE="${DEMO_KEY_FILE:-/data/session_secret.txt}"
    if [ -f "$SECRET_FILE" ]; then
        HOOKLINE_SESSION_SECRET="$(cat "$SECRET_FILE")"
    else
        umask 077
        head -c 32 /dev/urandom | base64 > "$SECRET_FILE"
        HOOKLINE_SESSION_SECRET="$(cat "$SECRET_FILE")"
    fi
    export HOOKLINE_SESSION_SECRET
fi

export HOST="${HOST:-0.0.0.0}"
export PORT="${PORT:-3000}"
export HOOKLINE_DB_PATH="${HOOKLINE_DB_PATH:-/data/hookline.sqlite}"
export HOOKLINE_MAIL_MODE="${HOOKLINE_MAIL_MODE:-log}"
export HOOKLINE_SEED="${HOOKLINE_SEED:-1}"

rm -f /tmp/demo-reset /tmp/node.pid

shutdown() {
    if [ -n "${NODE_PID:-}" ]; then
        kill -TERM "$NODE_PID" 2>/dev/null || true
    fi
    exit 0
}
trap shutdown TERM INT

# Reset periodico da demo: reinicia o processo com HOOKLINE_RESET_DB=1, que apaga o SQLite
# e recria com migrate + seed no boot (seedDev ja existe no repositorio). O container continua de pe.
# DEMO_RESET_HOURS controla o intervalo (padrao 6h, aceita fracao p/ teste); 0 desliga o laco.
HOURS="${DEMO_RESET_HOURS:-6}"
case "$HOURS" in ''|*[!0-9.]*) HOURS=6 ;; esac
if awk -v h="$HOURS" 'BEGIN{exit !(h+0 > 0)}'; then
    (
        while true; do
            sleep "$(awk -v h="$HOURS" 'BEGIN{s=h*3600; printf "%d", (s<10 ? 10 : s)}')"
            echo "[demo-reset] $(date -u '+%Y-%m-%dT%H:%M:%SZ') recriando o banco de demonstracao"
            touch /tmp/demo-reset
            PID="$(cat /tmp/node.pid 2>/dev/null || true)"
            kill -TERM "$PID" 2>/dev/null || true
        done
    ) &
fi

# Supervisor: o node e reiniciado aqui dentro, o container segue de pe
while true; do
    if [ -f /tmp/demo-reset ]; then
        rm -f /tmp/demo-reset
        HOOKLINE_RESET_DB=1 node dist/server/main.js &
    else
        node dist/server/main.js &
    fi
    NODE_PID=$!
    echo "$NODE_PID" > /tmp/node.pid
    set +e
    wait "$NODE_PID"
    set -e
    echo "[demo] servidor saiu; subindo novamente em 1s"
    sleep 1
done
