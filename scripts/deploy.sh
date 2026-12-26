#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LIVE_PROJECT="${BOARDPREP_LIVE_PROJECT:-boardprep}"
TEST_PROJECT="${BOARDPREP_TEST_PROJECT:-boardprep-test}"
IMAGE="${BOARDPREP_IMAGE_NAME:-boardprep}"
LIVE_PORT="${BOARDPREP_LIVE_PORT:-3000}"
TEST_PORT="${BOARDPREP_TEST_PORT:-3100}"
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
  BOARDPREP_LIVE_PORT     Local port for the live app (default: 3000)
  BOARDPREP_TEST_PORT     Local port for candidate testing (default: 3100)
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

if [[ ! "$LIVE_PORT" =~ ^[0-9]+$ || ! "$TEST_PORT" =~ ^[0-9]+$ || ! "$WAIT_SECONDS" =~ ^[0-9]+$ ]]; then
  echo "Ports and wait timeout must be non-negative integers." >&2
  exit 2
fi
if (( LIVE_PORT < 1 || LIVE_PORT > 65535 || TEST_PORT < 1 || TEST_PORT > 65535 || LIVE_PORT == TEST_PORT || WAIT_SECONDS < 1 )); then
  echo "Use distinct ports from 1 to 65535 and a wait timeout greater than zero." >&2
  exit 2
fi

cd "$ROOT"

if (( DRY_RUN )); then
  printf 'Would use environment file: %s\n' "$ENV_FILE"
  printf 'Would build and test %s:candidate on 127.0.0.1:%s\n' "$IMAGE" "$TEST_PORT"
  printf 'Would deploy %s:latest on 127.0.0.1:%s and retain %s:previous\n' "$IMAGE" "$LIVE_PORT" "$IMAGE"
  if (( ROLLBACK )); then
    echo "Rollback mode: restore ${IMAGE}:previous."
  fi
  exit 0
fi

for command in docker curl flock; do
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

if [[ -f "$ENV_FILE" ]]; then
  if [[ "$(realpath "$ENV_FILE")" != "$(realpath -m "$ROOT/.env")" ]]; then
    install -m 600 "$ENV_FILE" "$ROOT/.env"
    copied_env=1
  fi
elif [[ ! -f "$ROOT/.env" ]]; then
  echo "No .env file found. Configure $ENV_FILE or create $ROOT/.env." >&2
  exit 1
fi

test_stack_started=0
copied_env="${copied_env:-0}"
cleanup() {
  if (( test_stack_started )); then
    if ! docker compose -p "$TEST_PROJECT" down --remove-orphans; then
      echo "Warning: could not remove the candidate test stack." >&2
    fi
  fi
  if (( copied_env )); then
    rm -f -- "$ROOT/.env"
  fi
}
trap cleanup EXIT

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

echo "Building candidate image ${IMAGE}:candidate..."
BOARDPREP_IMAGE="${IMAGE}:candidate" docker compose build server

echo "Testing candidate on port ${TEST_PORT}..."
test_stack_started=1
BOARDPREP_IMAGE="${IMAGE}:candidate" BOARDPREP_PORT="$TEST_PORT" \
  docker compose -p "$TEST_PROJECT" up -d --no-build --force-recreate server
if ! site_is_up "$TEST_PORT"; then
  echo "Candidate failed its health check. The live service was not changed." >&2
  docker compose -p "$TEST_PROJECT" logs --tail 60 server >&2 || true
  exit 1
fi

had_previous=0
if docker image inspect "${IMAGE}:latest" >/dev/null 2>&1; then
  docker tag "${IMAGE}:latest" "${IMAGE}:previous"
  had_previous=1
fi
docker tag "${IMAGE}:candidate" "${IMAGE}:latest"

echo "Starting the new live version on port ${LIVE_PORT}..."
live_started=0
if BOARDPREP_IMAGE="${IMAGE}:latest" BOARDPREP_PORT="$LIVE_PORT" \
  docker compose -p "$LIVE_PROJECT" up -d --no-build --force-recreate server; then
  live_started=1
fi
if (( ! live_started )) || ! site_is_up "$LIVE_PORT"; then
  echo "Live deployment failed its start or health check. Restoring the previous version..." >&2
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

echo "Deploy finished. The new version is live on port ${LIVE_PORT}."
