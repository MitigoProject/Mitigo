#!/usr/bin/env bash
# Keeps the public Mitigo deployments on the current main commit.
# Called by .github/workflows/refresh-live.yml once a minute for 4 minutes.
#
# Exit code is always 0 unless the script itself breaks: a deployment that is
# still rolling out, or a missing Vercel token, is reported, never fatal.
set -uo pipefail

VERCEL_URL="${VERCEL_URL:-https://mitigo-seven.vercel.app}"
UAT_URL="${UAT_URL:-https://mitigo-uat.onrender.com}"
FIREBASE_URL="${FIREBASE_URL:-https://mitigo-1bba9.web.app}"
FORCE_REDEPLOY="${FORCE_REDEPLOY:-false}"
SHA="$(git rev-parse HEAD)"
SHORT="${SHA:0:7}"

say() { echo "[$(date -u +%H:%M:%S)] $*"; }

# json_get <file> <python expression using d>
json_get() {
  python3 -c "import json,sys
try:
  d=json.load(open(sys.argv[1]))
  print($2)
except Exception:
  print('')" "$1" 2>/dev/null
}

V_PROJECT_NAME=""
V_REPO_ID=""

# Resolve the project name and GitHub repo id once, so a redeploy can name them.
vercel_discover() {
  curl -fsS --max-time 30 -H "Authorization: Bearer $VERCEL_TOKEN" \
    "https://api.vercel.com/v9/projects/${VERCEL_PROJECT_ID}?teamId=${VERCEL_ORG_ID}" \
    -o /tmp/vercel-project.json 2>/dev/null || return 1
  V_PROJECT_NAME=$(json_get /tmp/vercel-project.json "d.get('name','')")
  V_REPO_ID=$(json_get /tmp/vercel-project.json "d.get('link',{}).get('repoId','')")
  [ -n "$V_PROJECT_NAME" ] && [ -n "$V_REPO_ID" ]
}

vercel_live_sha() {
  curl -fsS --max-time 30 -H "Authorization: Bearer $VERCEL_TOKEN" \
    "https://api.vercel.com/v6/deployments?projectId=${VERCEL_PROJECT_ID}&teamId=${VERCEL_ORG_ID}&target=production&state=READY&limit=1" \
    -o /tmp/vercel-deps.json 2>/dev/null || return 1
  json_get /tmp/vercel-deps.json "d.get('deployments',[{}])[0].get('meta',{}).get('githubCommitSha','')"
}

vercel_redeploy() {
  say "Vercel: requesting a production deployment of main (${SHORT})"
  curl -fsS --max-time 60 -X POST \
    -H "Authorization: Bearer $VERCEL_TOKEN" \
    -H "Content-Type: application/json" \
    "https://api.vercel.com/v13/deployments?teamId=${VERCEL_ORG_ID}" \
    -d "{\"name\":\"${V_PROJECT_NAME}\",\"project\":\"${VERCEL_PROJECT_ID}\",\"target\":\"production\",\"gitSource\":{\"type\":\"github\",\"repoId\":${V_REPO_ID},\"ref\":\"main\"}}" \
    -o /tmp/vercel-new.json 2>/tmp/vercel-new.err
  local url
  url=$(json_get /tmp/vercel-new.json "d.get('url','')")
  if [ -n "$url" ]; then say "Vercel: deployment queued - https://${url}"; return 0; fi
  say "Vercel: redeploy request failed: $(cat /tmp/vercel-new.err 2>/dev/null | head -c 300)"
  return 1
}

# --- Render: wake the free UAT instance if it is asleep ---------------------
check_uat() {
  local url="${UAT_URL%/}/api/public/health"
  if curl -fsS --max-time 45 "$url" >/dev/null 2>&1; then
    say "Render: UAT awake"
    return 0
  fi
  say "Render: UAT is not answering - dispatching the keep-uat-awake workflow"
  if command -v gh >/dev/null 2>&1; then
    gh workflow run keep-uat-awake.yml --ref main >/dev/null 2>&1 \
      && say "Render: wake workflow dispatched" \
      || say "Render: could not dispatch the wake workflow"
  fi
  curl -fsS --max-time 90 "$url" >/dev/null 2>&1 && say "Render: UAT awake after wake" || say "Render: UAT still waking"
}

# --- Run: 4 passes, about a minute apart ------------------------------------
vercel_ready=0
if [ -z "${VERCEL_TOKEN:-}" ] || [ -z "${VERCEL_PROJECT_ID:-}" ] || [ -z "${VERCEL_ORG_ID:-}" ]; then
  say "Vercel: token/project secrets not set - reporting only, no redeploy"
  vercel_ready=-1
elif vercel_discover; then
  vercel_ready=1
  say "Vercel: project ${V_PROJECT_NAME} (repo ${V_REPO_ID})"
else
  say "Vercel: could not read project settings - reporting only"
  vercel_ready=-1
fi

for pass in 1 2 3 4 5; do
  pass_started=$(date +%s)
  say "--- pass $pass of 5 (main ${SHORT})"

  if [ "$vercel_ready" -eq 1 ]; then
    live=$(vercel_live_sha) && {
      if [ "$live" = "$SHA" ] && [ "$FORCE_REDEPLOY" != "true" ]; then
        say "Vercel: production is on ${SHORT} (current)"
      else
        [ -n "$live" ] && say "Vercel: production is on ${live:0:7}, main is ${SHORT}"
        [ -z "$live" ] && say "Vercel: no READY production deployment found"
        # Trigger once per workflow run (pass 1) so a build in flight is not spammed.
        if [ "$pass" -eq 1 ]; then vercel_redeploy || true; else say "Vercel: redeploy already requested, waiting"; fi
      fi
    } || say "Vercel: API unreachable this minute"

    if curl -fsS --max-time 15 "${VERCEL_URL%/}/api/public/health" -o /tmp/live-health.json 2>/dev/null; then
      bad=$(json_get /tmp/live-health.json "','.join(d.get('missing') or [])")
      if [ -n "$bad" ]; then say "Vercel: WARNING deployment is missing server env: ${bad}"; fi
    fi
  fi

  check_uat

  if curl -fsS --max-time 20 "${FIREBASE_URL%/}/" >/dev/null 2>&1; then
    say "Firebase: hosting reachable"
  else
    say "Firebase: hosting not answering (informational)"
  fi

  if [ "$pass" -lt 5 ]; then
    waited=$(( $(date +%s) - pass_started ))
    left=$(( 60 - waited ))
    if [ "$left" -gt 0 ]; then sleep "$left"; fi
  fi
done
say "refresh-live finished"
exit 0
