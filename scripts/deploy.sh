#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LIVE_PROJECT="${BOARDPREP_LIVE_PROJECT:-boardprep}"
IMAGE="${BOARDPREP_IMAGE_NAME:-boardprep}"
LIVE_PORT=3000 
WAIT_SECONDS="${BOARDPREP_WAIT_SECONDS:-120}"
ENV_FILE="${BOARDPREP_ENV_FILE:-/opt/boardprep/.env}"
DRY_RUN=0
ROLLBACK=0

usage() {
  cat <<'EOF'
Usage: ./scripts/deploy.sh [--rollback] [--dry-run]

Options:
  --rollback  Restore the previous image and verify the live server.
  --dry-run   Show the deployment plan without changing anything.
  -h, --help  Show this help.

Environment:
  BOARDPREP_ENV_FILE      Persistent environment file (default: /opt/boardprep/.env)
  BOARDPREP_WAIT_SECONDS  Health-check timeout (default: 120)
EOF
}

while (($#)); do
  case "$1" in
    --rollback) ROLLBACK=1 ;;
    --dry-run) DRY_RUN=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

if [[ ! "$WAIT_SECONDS" =~ ^[0-9]+$ ]]; then
  echo "Wait timeout must be a positive integer." >&2
  exit 2
fi
if (( WAIT_SECONDS < 1 )); then
  echo "Wait timeout must be greater than zero." >&2
  exit 2
fi

cd "$ROOT"

if (( DRY_RUN )); then
  printf 'Would use environment file: %s\n' "$ENV_FILE"
  printf 'Would build %s:candidate, then replace the live service on 127.0.0.1:%s\n' "$IMAGE" "$LIVE_PORT"
  printf 'Would retain %s:previous for rollback; the live service will be briefly unavailable during replacement\n' "$IMAGE"
  if (( ROLLBACK )); then
    echo "Rollback mode: restore ${IMAGE}:previous."
  fi
  exit 0
fi

for command in git docker curl flock; do
  if ! command -v "$command" >/dev/null 2>&1; then
    echo "Required command not found: $command" >&2
    exit 1
  fi
done

exec 9>"${BOARDPREP_DEPLOY_LOCK_FILE:-/tmp/boardprep-deploy.lock}"
if ! flock -n 9; then
  echo "Another deployment is already running." >&2
  exit 1
fi

if ! docker info >/dev/null 2>&1; then
  echo "Docker is unavailable. Start Docker Engine and try again." >&2
  exit 1
fi
if ! docker compose version >/dev/null 2>&1; then
  echo "Docker Compose v2 is required." >&2
  exit 1
fi

git pull

copied_env=0
if [[ -f "$ENV_FILE" ]]; then
  if [[ "$(realpath "$ENV_FILE")" != "$(realpath -m "$ROOT/.env")" ]]; then
    install -m 600 "$ENV_FILE" "$ROOT/.env"
    copied_env=1
  fi
elif [[ ! -f "$ROOT/.env" ]]; then
  echo "No .env file found. Configure $ENV_FILE or create $ROOT/.env." >&2
  exit 1
fi

cleanup() {
  if (( copied_env )); then
    rm -f -- "$ROOT/.env"
  fi
}
trap cleanup EXIT

read_env_value() {
  local name="$1"
  local line value

  line="$(grep -E "^[[:space:]]*(export[[:space:]]+)?${name}=" "$ROOT/.env" | tail -n 1 || true)"
  value="${line#*=}"
  value="${value%$'\r'}"
  value="${value#"${value%%[![:space:]]*}"}"
  value="${value%"${value##*[![:space:]]}"}"
  if [[ "${value:0:1}" == '"' && "${value: -1}" == '"' ]] ||
    [[ "${value:0:1}" == "'" && "${value: -1}" == "'" ]]; then
    value="${value:1:${#value}-2}"
  fi
  printf '%s' "$value"
}

is_service_role_key() {
  local key="$1"
  local service_key="$2"
  local payload decoded

  SERVICE_ROLE_KEY_REASON=""
  if [[ "$key" == sb_secret_* ]]; then
    SERVICE_ROLE_KEY_REASON="secret-key prefix"
    return 0
  fi
  if [[ -n "$service_key" && "$key" == "$service_key" ]]; then
    SERVICE_ROLE_KEY_REASON="matches SUPABASE_SERVICE_ROLE_KEY"
    return 0
  fi

  if [[ "$key" =~ ^[^.]+\.([^.]+)\.[^.]+$ ]]; then
    payload="${BASH_REMATCH[1]}"
    case $((${#payload} % 4)) in
      2) payload+="==" ;;
      3) payload+="=" ;;
    esac
    if decoded="$(printf '%s' "$payload" | tr '_-' '/+' | base64 --decode 2>/dev/null)" &&
      grep -Eq '"role"[[:space:]]*:[[:space:]]*"service_role"' <<<"$decoded"; then
      SERVICE_ROLE_KEY_REASON="JWT role is service_role"
      return 0
    fi
  fi
  return 1
}

anon_key="$(read_env_value SUPABASE_ANON_KEY)"
service_role_key="$(read_env_value SUPABASE_SERVICE_ROLE_KEY)"
if [[ -n "$anon_key" ]] && is_service_role_key "$anon_key" "$service_role_key"; then
  echo "Unsafe SUPABASE_ANON_KEY in $ENV_FILE ($SERVICE_ROLE_KEY_REASON): use the Supabase anon or publishable key; keep the service-role key only in SUPABASE_SERVICE_ROLE_KEY." >&2
  exit 1
fi

site_is_up() {
  local port="$1"
  local deadline=$((SECONDS + WAIT_SECONDS))
  local health

  while (( SECONDS < deadline )); do
    if health="$(curl -fsS --max-time 5 "http://127.0.0.1:${port}/api/health" 2>/dev/null)" &&
      grep -Eq '"ok"[[:space:]]*:[[:space:]]*true' <<<"$health" &&
      curl -fsS --max-time 15 "http://127.0.0.1:${port}/login" -o /dev/null; then
      return 0
    fi
    sleep 3
  done
  return 1
}

if (( ROLLBACK )); then
  if ! docker image inspect "${IMAGE}:previous" >/dev/null 2>&1; then
    echo "No previous image (${IMAGE}:previous) is available to restore." >&2
    exit 1
  fi
  docker tag "${IMAGE}:previous" "${IMAGE}:latest"
  BOARDPREP_IMAGE="${IMAGE}:latest" BOARDPREP_PORT="$LIVE_PORT" \
    docker compose -p "$LIVE_PROJECT" up -d --no-build --force-recreate server
  if ! site_is_up "$LIVE_PORT"; then
    echo "Rollback started, but the site did not pass its health check. Check: docker compose -p $LIVE_PROJECT logs server" >&2
    exit 1
  fi
  echo "Rollback finished. The previous version is live."
  exit 0
fi

echo "Building image ${IMAGE}:candidate..."
(
  # The copied .env is the deployment source of truth; runner process variables can override it.
  unset SUPABASE_ANON_KEY
  BOARDPREP_IMAGE="${IMAGE}:candidate" docker compose build server
)

had_previous=0
if docker image inspect "${IMAGE}:latest" >/dev/null 2>&1; then
  docker tag "${IMAGE}:latest" "${IMAGE}:previous"
  had_previous=1
fi
docker tag "${IMAGE}:candidate" "${IMAGE}:latest"

echo "Replacing the live version on port ${LIVE_PORT}..."
live_started=0
if BOARDPREP_IMAGE="${IMAGE}:latest" BOARDPREP_PORT="$LIVE_PORT" \
  docker compose -p "$LIVE_PROJECT" up -d --no-build --force-recreate server; then
  live_started=1
fi
if (( ! live_started )) || ! site_is_up "$LIVE_PORT"; then
  echo "Live deployment failed its start or health check. Restoring the previous version..." >&2
  docker compose -p "$LIVE_PROJECT" logs --tail 60 server >&2 || true
  if (( had_previous )); then
    docker tag "${IMAGE}:previous" "${IMAGE}:latest"
    if BOARDPREP_IMAGE="${IMAGE}:latest" BOARDPREP_PORT="$LIVE_PORT" \
      docker compose -p "$LIVE_PROJECT" up -d --no-build --force-recreate server &&
      site_is_up "$LIVE_PORT"; then
      echo "The previous version is live again." >&2
    else
      echo "The previous version could not be restored or did not pass its health check. Check: docker compose -p $LIVE_PROJECT logs server" >&2
    fi
  else
    echo "No prior image was available for automatic rollback. Check: docker compose -p $LIVE_PROJECT logs server" >&2
  fi
  exit 1
fi

# Friday runs from a copy in ~/.local/bin, so refresh it with each deploy (only where it was installed).
if [[ -f "$HOME/.local/bin/friday" ]]; then
  install -m 755 "$ROOT/scripts/friday.py" "$HOME/.local/bin/friday" && echo "Friday updated." || echo "Could not update Friday." >&2
fi
# The `server` scene alias runs ~/fun/server.py: refresh it the same way.
if [[ -f "$HOME/fun/server.py" ]]; then
  install -m 644 "$ROOT/scripts/server.py" "$HOME/fun/server.py" && echo "Server scene updated." || echo "Could not update the server scene." >&2
fi

# The night watchdog too, only where it was installed (python3 scripts/watchdog.py install).
if [[ -f "$HOME/.local/bin/boardprep-watchdog" ]]; then
  install -m 755 "$ROOT/scripts/watchdog.py" "$HOME/.local/bin/boardprep-watchdog" && echo "Watchdog updated." || echo "Could not update the watchdog." >&2
fi

echo "Deploy finished. The new version is live on port ${LIVE_PORT}."
