#!/usr/bin/env bash
# Updates a Docker Compose install of Karaoke Studio without cutting off other people's jobs.
#
#   scripts/update_when_idle.sh                      # update if origin/main has a new commit
#   scripts/update_when_idle.sh --force              # rebuild and restart even without one
#   scripts/update_when_idle.sh --force-during-show  # the same, even under a karaoke night
#
# 1. Fetches origin/main and stops if the running container was already built from it
#    (unless --force). What runs is the commit in <data dir>/.update_deployed, written after
#    each restart; the checkout's HEAD stands in until that file exists. So an update whose
#    build or restart failed is tried again by the next call.
# 2. Moves to a new commit only once its CI run on GitHub has passed. A failed run leaves
#    the install where it is; a run still going is waited for (UPDATE_CI_WAIT_SEC, default
#    900 s), then left for the next call. Where there is no result to read (origin is not on
#    GitHub, the API cannot be reached, the commit has no CI run) the update goes ahead and
#    says so, unless an earlier call saw that commit's run failed or still going (kept in
#    <data dir>/.update_ci_hold): then it stays until a result can be read again.
#    --force does not skip this; UPDATE_REQUIRE_CI=0 does.
#    While a karaoke night is on (the server's job report says "show": true) it stops
#    here, before anything is built or paused, and leaves the update for a later run.
#    --force waits as well, and is carried out by the first run after the night (kept in
#    <data dir>/.update_force_pending); only --force-during-show goes ahead.
# 3. Resets the checkout and builds the new image while the old container keeps serving.
#    A night that began during the build stops it here too: the next run restarts.
# 4. Writes <data dir>/.update_draining: the running server stops accepting new songs,
#    uploads, renders and re-made stems (503), while editing and playback keep working.
# 5. Waits until the server's <data dir>/.jobs_active says no job runs, the file goes stale
#    (the server is not answering), or UPDATE_DRAIN_MAX_SEC (default 2700 s) passes. A night
#    that begins during the wait ends it: new jobs are let in again and a later run restarts.
# 6. Recreates the container. The new server removes the marker when it starts; this script
#    also removes it on exit, so a failed build never leaves new jobs paused.
# 7. Waits for Docker to call the new container healthy (UPDATE_HEALTH_WAIT_SEC, default
#    180 s; 0 skips this). If it does not come up, the script shows its last log lines, puts
#    the checkout and the image back as they were, starts the old version again and exits 1.
#    The commit is then written to <data dir>/.update_failed and left alone until a newer
#    commit arrives or --force asks for it again. A start that compose itself refuses goes
#    back the same way, but the commit is not marked: the next call tries it again.
#    When the container that was serving was already unhealthy while running (the server's
#    own health check fails, as while it cannot read its library), a new one that runs and
#    is unhealthy too stays, with an alert: going back would mend nothing.
# 8. Between commits it keeps yt-dlp working (UPDATE_SELF_HEAL=1, the default): YouTube
#    changes under yt-dlp every few weeks, and before this a server with nothing new on main
#    kept the yt-dlp of its last update. Once a day, and on every call while the server
#    reports YouTube failing ("youtube_failing": true in its job report) or the last check
#    failed (<data dir>/canary.json), it asks the container whether PyPI has a newer
#    yt-dlp. When it does, it builds the image again with it and restarts the way an update
#    does: never during a karaoke night, after running jobs, and back to the old image if
#    the new container does not come up. A refresh to the same yt-dlp is not tried again for
#    UPDATE_REFRESH_GAP_SEC (6 hours), and none is tried while YTDLP_REFRESH is set.
#    While YouTube fails and PyPI has no newer release, it tries yt-dlp's nightly build
#    instead (UPDATE_YTDLP_NIGHTLY=1, the default): a fix for a change at YouTube is in the
#    nightly days before it is in a release. A nightly is kept only if the check passes on
#    the new container; when it does not, the image from before it is put back. While a
#    nightly is kept (<data dir>/.ytdlp_channel names it), every build installs nightly
#    builds, until a release as new as that nightly is out.
#    Once a day, and after each update, it runs the YouTube and lyrics check in the
#    container (python -m backend.tools.canary), which alerts the owner when it fails.
#    UPDATE_SELF_HEAL=0 turns all of this off.
# 9. With ALERT_WEBHOOK_URL set (an ntfy topic, or a Telegram bot's sendMessage address with
#    its chat_id), a build that fails, a commit whose CI run failed, a container that does
#    not come up and an old version that does not come back each send one line there. A
#    failed build and a failed CI run are said once per commit, though every run meets them
#    again. The server sends its own (YouTube failing, the daily check) to the same address.
#
# 10. Every run that gets the lock writes <data dir>/.update_report (when it ran, how it
#    ended, its last line), which the server shows on the Server stats page and watches:
#    no report for hours alerts the owner. A fetch that fails twice in a row, and a server
#    whose container is there but has stopped writing its job report, each send one alert
#    until they are over. UPDATE_HEARTBEAT_URL is asked (a plain GET) after every run that
#    ended well, for a dead-man's switch outside this computer.
# 11. Before a build it looks at the free space where Docker keeps its images. With less
#    than UPDATE_BUILD_MIN_FREE_MB (6144; 0 never looks) it removes Docker's unused build
#    cache and unnamed images, then all build cache, and if that is still not enough it
#    leaves the build for a later run and alerts once: a build that fills the disk would
#    take the running server's saves with it.
#
# Only one update runs at a time (a lock on <data dir>/.update_lock, where flock is
# installed): a second call made while one is building or waiting leaves it to finish.
#
# Settings come from the environment, then the repo's .env: KARAOKE_DATA_DIR (the host path
# compose mounts, default ./workspace_data), UPDATE_DRAIN_MAX_SEC, UPDATE_REQUIRE_CI (1),
# UPDATE_CI_WAIT_SEC, UPDATE_CI_TOKEN (a GitHub token that can read the repository's
# Actions runs; only a private repository needs one) and UPDATE_CI_REPO (owner/name, read
# from the origin URL by default). For tests and other hosts: UPDATE_BRANCH (main),
# UPDATE_DRAIN_POLL_SEC (10), UPDATE_DRAIN_STALE_SEC (60), UPDATE_CI_POLL_SEC (30),
# UPDATE_CI_WORKFLOW (ci.yml), UPDATE_CI_API_URL (https://api.github.com), COMPOSE_CMD
# ("docker compose"), DOCKER_CMD ("docker"), UPDATE_SERVICE (the compose service,
# karaoke-studio), UPDATE_HEALTH_POLL_SEC (5), UPDATE_ROLLBACK_IMAGE (the name the old
# image is kept under during an update, karaoke-studio-update:previous), YTDLP_REFRESH
# (the build argument that makes the image install the newest yt-dlp when it changes; the
# day by default), UPDATE_SELF_HEAL (1), UPDATE_YTDLP_NIGHTLY (1), UPDATE_REFRESH_GAP_SEC (21600),
# UPDATE_CANARY_TIMEOUT_SEC (600), ALERT_WEBHOOK_URL (empty: no alerts) and
# UPDATE_HEARTBEAT_URL (empty: nothing is asked), UPDATE_BUILD_MIN_FREE_MB (6144) and
# UPDATE_DF_CMD ("df").
set -euo pipefail

# Everything runs from one function, parsed before the first line runs: the git reset below
# may rewrite this very file
main() {
  REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  cd "$REPO_DIR"

  # --force rebuilds and restarts without a new commit, and tries a commit that did not come
  # up again. It still waits for a karaoke night to end, as every update does: "Update now"
  # in the studio ends in --force, and anybody signed in could press it over a song.
  # --force-during-show is --force that restarts under a night too, for the owner at a shell
  FORCE=0
  DURING_SHOW=0
  case "${1:-}" in
    --force) FORCE=1 ;;
    --force-during-show)
      FORCE=1
      DURING_SHOW=1
      ;;
    "") ;;
    *)
      echo "usage: $0 [--force | --force-during-show]" >&2
      exit 2
      ;;
  esac

  # The last line logged is what this run came to, for its report (below)
  LAST_LINE=""
  log() {
    LAST_LINE="$*"
    echo "[update_when_idle] $(date '+%Y-%m-%dT%H:%M:%S%z') $*"
  }

  # A setting from the environment, else the last NAME=value line of .env, else the default
  setting() {
    local name="$1" default="$2" value=""
    if [[ -n "${!name:-}" ]]; then
      printf '%s' "${!name}"
      return
    fi
    if [[ -f .env ]]; then
      value="$(sed -n "s/^[[:space:]]*${name}[[:space:]]*=[[:space:]]*//p" .env | tail -n 1)"
      value="${value%\"}"
      value="${value#\"}"
      value="${value%\'}"
      value="${value#\'}"
    fi
    printf '%s' "${value:-$default}"
  }

  DATA_DIR="$(setting KARAOKE_DATA_DIR ./workspace_data)"
  [[ "$DATA_DIR" = /* ]] || DATA_DIR="$REPO_DIR/${DATA_DIR#./}"
  MAX_WAIT="$(setting UPDATE_DRAIN_MAX_SEC 2700)"
  [[ "$MAX_WAIT" =~ ^[0-9]+$ ]] || MAX_WAIT=2700
  POLL="${UPDATE_DRAIN_POLL_SEC:-10}"
  STALE="${UPDATE_DRAIN_STALE_SEC:-60}"
  BRANCH="${UPDATE_BRANCH:-main}"
  read -r -a COMPOSE <<<"${COMPOSE_CMD:-docker compose}"
  read -r -a DOCKER <<<"${DOCKER_CMD:-docker}"
  SERVICE="${UPDATE_SERVICE:-karaoke-studio}"
  # Without the lock's descriptor (9, below): a helper one of them leaves running would
  # otherwise hold the lock after this script ended, and no update could start again
  compose() { "${COMPOSE[@]}" "$@" 9>&-; }
  docker_cli() { "${DOCKER[@]}" "$@" 9>&-; }

  # A timer's call can still be building or waiting for jobs when the next one, or a forced
  # update, starts. Two at once would reset the checkout under a build and restart twice
  mkdir -p "$DATA_DIR"
  if command -v flock >/dev/null 2>&1 && exec 9>"$DATA_DIR/.update_lock"; then
    if ! flock -n 9; then
      log "Another update is still running; leaving this one to it"
      exit 0
    fi
  fi

  DRAIN_FILE="$DATA_DIR/.update_draining"
  JOBS_FILE="$DATA_DIR/.jobs_active"
  # A forced update that met a night: the request that asked for it is gone by the next
  # run, so the wish is kept here and the first run after the night carries it out
  FORCE_PENDING_FILE="$DATA_DIR/.update_force_pending"
  if [[ "$FORCE" -eq 0 && -f "$FORCE_PENDING_FILE" ]]; then
    FORCE=1
    log "A forced update is waiting since a show was on; it is tried again now"
  fi
  wait_for_the_show() {
    if ((FORCE)); then
      { date +%s >"$FORCE_PENDING_FILE"; } 2>/dev/null || true
      log "The forced update is kept for the first run after the show." \
        "--force-during-show restarts under it"
    fi
  }

  # Every run that got the lock reports in: when it ran, how it ended and its last line.
  # The server reads the file (services/owner_watch.py), shows it on the Server stats page
  # and alerts the owner when no run has reported for hours: a timer that stopped, or a
  # script that dies before it gets here, used to say nothing at all
  REPORT_FILE="$DATA_DIR/.update_report"
  write_report() {
    local status="$1" note
    # Cut before the quotes are escaped, so the cut cannot fall inside an escape
    note="${LAST_LINE//[[:cntrl:]]/ }"
    note="${note:0:300}"
    note="${note//\\/\\\\}"
    note="${note//\"/\\\"}"
    { printf '{"at": %s, "status": %s, "note": "%s"}\n' "$(date +%s)" "$status" "$note" \
      >"$REPORT_FILE.tmp" && mv "$REPORT_FILE.tmp" "$REPORT_FILE"; } 2>/dev/null || true
  }
  # A dead-man's switch outside this computer (a healthchecks.io check, say), asked after
  # every run that ended well: when neither this script nor the server can say anything,
  # its silence is what tells the owner. The address is never logged
  HEARTBEAT_URL="$(setting UPDATE_HEARTBEAT_URL "")"
  finish() {
    local status="$1"
    write_report "$status"
    if [[ "$status" == "0" && -n "$HEARTBEAT_URL" ]] && command -v curl >/dev/null 2>&1; then
      curl --silent --max-time 10 --output /dev/null "$HEARTBEAT_URL" 9>&- || true
    fi
  }
  # "null": the run is still going
  write_report null
  trap 'finish $?' EXIT

  # One alert per trouble, not one per run: the marker is written when the alert is sent and
  # removed when the trouble is over. With a third argument the trouble is that one thing
  # (a commit): the same name alerts again for another
  alert_once() {
    local marker="$DATA_DIR/.update_alerted_$1" what="${3:-1}"
    [[ -f "$marker" && "$(head -n 1 "$marker" 2>/dev/null)" == "$what" ]] && return 0
    send_alert "$2"
    { printf '%s\n' "$what" >"$marker"; } 2>/dev/null || true
  }
  alert_over() {
    rm -f "$DATA_DIR/.update_alerted_$1"
  }
  # The commit the running container was built from. The checkout cannot say: it moves to
  # the new commit before the build, and stays there when the build or the restart fails
  DEPLOYED_FILE="$DATA_DIR/.update_deployed"

  # Whether a karaoke night is on: the server writes "show": true into its job report while
  # a host screen is there and its room is singing or signing up, and for an hour after the
  # last thing that happened in it. A report the server has stopped rewriting says nothing
  # about now.
  show_is_on() {
    [[ -f "$JOBS_FILE" ]] || return 1
    local written now
    written="$(stat -c %Y "$JOBS_FILE" 2>/dev/null || echo 0)"
    now="$(date +%s)"
    ((now - written <= STALE)) || return 1
    grep -q '"show":[[:space:]]*true' "$JOBS_FILE"
  }

  record_deployed() {
    { mkdir -p "$DATA_DIR" && printf '%s\n' "$1" >"$DEPLOYED_FILE.tmp" &&
      mv "$DEPLOYED_FILE.tmp" "$DEPLOYED_FILE"; } 2>/dev/null ||
      log "Could not write $DEPLOYED_FILE"
  }

  HEALTH_WAIT="$(setting UPDATE_HEALTH_WAIT_SEC 180)"
  [[ "$HEALTH_WAIT" =~ ^[0-9]+$ ]] || HEALTH_WAIT=180
  HEALTH_POLL="${UPDATE_HEALTH_POLL_SEC:-5}"
  # A container that keeps dying is restarted by Docker over and over; this many restarts
  # is enough to stop waiting for it
  HEALTH_MAX_RESTARTS=3
  # A container without a health check can only be seen running; it has to stay up this long
  HEALTH_SETTLE=15
  ((HEALTH_SETTLE <= HEALTH_WAIT)) || HEALTH_SETTLE="$HEALTH_WAIT"
  ROLLBACK_IMAGE="${UPDATE_ROLLBACK_IMAGE:-karaoke-studio-update:previous}"
  # The commit whose container did not come up, so the next call does not take the server
  # down for it again
  FAILED_FILE="$DATA_DIR/.update_failed"
  # The name compose gives the service's image, once the image the running container was
  # made from is kept as ROLLBACK_IMAGE; empty while there is nothing to go back to
  OLD_IMAGE=""
  HEALTH_NOTE=""
  HEALTH_DIED=0

  service_container() {
    compose ps -a -q "$SERVICE" 2>/dev/null | head -n 1
  }

  # Gives the running container's image a name of its own before the build takes its name
  # away, so it is still there to go back to. Without a running container, or where Docker
  # cannot be asked, there is nothing to go back to and the update goes on as before
  keep_running_image() {
    local cid image_id name
    cid="$(service_container)" || cid=""
    [[ -n "$cid" ]] || return 0
    image_id="$(docker_cli inspect --format '{{.Image}}' "$cid" 2>/dev/null)" || return 0
    name="$(docker_cli inspect --format '{{.Config.Image}}' "$cid" 2>/dev/null)" || return 0
    [[ -n "$image_id" && -n "$name" ]] || return 0
    docker_cli tag "$image_id" "$ROLLBACK_IMAGE" >/dev/null 2>&1 || return 0
    OLD_IMAGE="$name"
  }

  # A build writes gigabytes where Docker keeps its images, on a disk the songs share. One
  # that runs out of room half way fails, and one that fills the disk takes the running
  # server's saves with it. So before a build: with less than UPDATE_BUILD_MIN_FREE_MB free,
  # Docker's unused build cache and unnamed images are removed (the next build is slower,
  # nothing else is lost), and with still too little the build is left for a later run
  BUILD_MIN_FREE="$(setting UPDATE_BUILD_MIN_FREE_MB 6144)"
  [[ "$BUILD_MIN_FREE" =~ ^[0-9]+$ ]] || BUILD_MIN_FREE=6144
  read -r -a DF <<<"${UPDATE_DF_CMD:-df}"

  # MB free where Docker keeps its images, else on the data folder's disk; nothing when it
  # cannot be read
  free_mb() {
    local dir out
    dir="$(docker_cli info --format '{{.DockerRootDir}}' 2>/dev/null)" || dir=""
    [[ -n "$dir" && -d "$dir" ]] || dir="$DATA_DIR"
    out="$("${DF[@]}" -Pm "$dir" 2>/dev/null | awk 'NR == 2 { print $4 }')" || out=""
    [[ "$out" =~ ^[0-9]+$ ]] && printf '%s' "$out"
    return 0
  }

  make_room_to_build() {
    local free
    ((BUILD_MIN_FREE > 0)) || return 0
    free="$(free_mb)"
    if [[ -z "$free" ]]; then
      log "Could not read the free disk space; building without knowing it"
      return 0
    fi
    if ((free >= BUILD_MIN_FREE)); then
      alert_over no_room_to_build
      return 0
    fi
    log "$free MB free, and a build wants $BUILD_MIN_FREE MB: removing Docker's unused build" \
      "cache and unnamed images"
    docker_cli builder prune --force >/dev/null 2>&1 || true
    docker_cli image prune --force >/dev/null 2>&1 || true
    free="$(free_mb)"
    if [[ -n "$free" ]] && ((free < BUILD_MIN_FREE)); then
      # Every layer no image uses: the next build starts from nothing, which takes longer
      log "$free MB free after that: removing all of Docker's build cache"
      docker_cli builder prune --all --force >/dev/null 2>&1 || true
      free="$(free_mb)"
    fi
    if [[ -n "$free" ]] && ((free < BUILD_MIN_FREE)); then
      # A refresh that never built is tried again on the next call
      ((REFRESH == 0)) || rm -f "$TRIED_FILE"
      alert_once no_room_to_build "The disk has $free MB free, too little to build an update ($BUILD_MIN_FREE MB, UPDATE_BUILD_MIN_FREE_MB), even after Docker's build cache was removed. The server keeps running ${DEPLOYED:0:7}; no update arrives until there is room."
      log "$free MB free is too little to build (UPDATE_BUILD_MIN_FREE_MB=$BUILD_MIN_FREE);" \
        "the server keeps running ${DEPLOYED:0:7}"
      exit 1
    fi
    log "${free:-An unknown number of} MB free now; building"
    alert_over no_room_to_build
  }

  # "<status> <health> <restarts>" of the service's container as Docker tells it, or
  # nothing when there is no container or Docker cannot be asked
  container_state() {
    local cid
    cid="$(service_container)" || cid=""
    [[ -n "$cid" ]] || return 0
    docker_cli inspect --format \
      '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} {{.RestartCount}}' \
      "$cid" 2>/dev/null || true
  }

  # Whether the container that is serving now is already one Docker calls unhealthy, while
  # it runs: its health check fails for something a restart does not mend (it could not read
  # its library, say). The new version is then not judged by a check the old one fails too
  WAS_UNHEALTHY=0
  note_health_before() {
    local status health restarts
    read -r status health restarts <<<"$(container_state)"
    if [[ "$status" == "running" && "$health" == "unhealthy" ]]; then
      WAS_UNHEALTHY=1
      log "The running container is not healthy as it is; the new one is not held to that"
    fi
  }

  # Returns 0 once Docker calls the service's container healthy (or there is nothing to
  # ask), 1 when it is not by UPDATE_HEALTH_WAIT_SEC or keeps dying; HEALTH_NOTE says which,
  # and HEALTH_DIED is 1 when it kept dying
  came_up() {
    local started elapsed state status health restarts
    HEALTH_DIED=0
    ((HEALTH_WAIT > 0)) || return 0
    started="$(date +%s)"
    while :; do
      state="$(container_state)"
      if [[ -z "$state" ]]; then
        log "Docker does not say how the container is doing; taking it as started"
        return 0
      fi
      read -r status health restarts <<<"$state"
      elapsed=$(($(date +%s) - started))
      if [[ "$health" == "healthy" ]]; then
        return 0
      fi
      if [[ "$health" == "none" && "$status" == "running" ]] && ((elapsed >= HEALTH_SETTLE)); then
        return 0
      fi
      if [[ "$restarts" =~ ^[0-9]+$ ]] && ((restarts >= HEALTH_MAX_RESTARTS)); then
        HEALTH_NOTE="it stopped and was restarted $restarts times"
        HEALTH_DIED=1
        return 1
      fi
      if ((elapsed >= HEALTH_WAIT)); then
        HEALTH_NOTE="after ${elapsed}s it is $status, health: $health"
        return 1
      fi
      sleep "$HEALTH_POLL"
    done
  }

  show_container_log() {
    local cid
    cid="$(service_container)" || cid=""
    [[ -n "$cid" ]] || return 0
    docker_cli logs --tail 40 "$cid" 2>&1 | sed 's/^/    | /' || true
  }

  REQUIRE_CI="$(setting UPDATE_REQUIRE_CI 1)"
  CI_WAIT="$(setting UPDATE_CI_WAIT_SEC 900)"
  [[ "$CI_WAIT" =~ ^[0-9]+$ ]] || CI_WAIT=900
  CI_TOKEN="$(setting UPDATE_CI_TOKEN "")"
  CI_REPO="$(setting UPDATE_CI_REPO "")"
  CI_POLL="${UPDATE_CI_POLL_SEC:-30}"
  CI_WORKFLOW="${UPDATE_CI_WORKFLOW:-ci.yml}"
  CI_API="${UPDATE_CI_API_URL:-https://api.github.com}"
  # A commit's CI run exists within seconds of the push; none after this long means none
  # is coming (CI skipped for the commit, or Actions is off)
  CI_NO_RUN_GRACE=120
  # The commit whose CI run was last seen failed or still going. Calls are minutes apart and
  # share nothing else, so without it a later call that cannot read the result would deploy
  # a commit an earlier call had refused
  CI_HOLD_FILE="$DATA_DIR/.update_ci_hold"

  ci_hold() {
    { mkdir -p "$DATA_DIR" && printf '%s\n' "$1" >"$CI_HOLD_FILE.tmp" &&
      mv "$CI_HOLD_FILE.tmp" "$CI_HOLD_FILE"; } 2>/dev/null ||
      log "Could not write $CI_HOLD_FILE; a later call may not know CI held ${1:0:7} back"
  }

  ci_held() {
    [[ -f "$CI_HOLD_FILE" && "$(head -n 1 "$CI_HOLD_FILE" 2>/dev/null)" == "$1" ]]
  }

  # Prints what the CI workflow's newest run says about a commit: "passed",
  # "failed:<conclusion>", "running", "none" (no run for it) or "unknown:<why>"
  ci_verdict() {
    local sha="$1" body code status conclusion
    local -a auth=()
    [[ -n "$CI_TOKEN" ]] && auth=(-H "Authorization: Bearer $CI_TOKEN")
    body="$(mktemp)"
    code="$(curl --silent --max-time 20 --output "$body" --write-out '%{http_code}' \
      -H 'Accept: application/vnd.github+json' ${auth[@]+"${auth[@]}"} \
      "$CI_API/repos/$CI_REPO/actions/workflows/$CI_WORKFLOW/runs?head_sha=$sha&per_page=1")" ||
      code="000"
    if [[ "$code" != "200" ]]; then
      rm -f "$body"
      if [[ "$code" == "000" ]]; then
        echo "unknown:GitHub's API did not answer"
      else
        echo "unknown:GitHub's API answered HTTP $code"
      fi
      return
    fi
    # The first "status" and "conclusion" in the reply are the run's own (it asks for one run)
    status="$(grep -o '"status"[[:space:]]*:[[:space:]]*"[a-z_]*"' "$body" | head -n 1 |
      sed 's/.*"\([a-z_]*\)"$/\1/')"
    conclusion="$(grep -o '"conclusion"[[:space:]]*:[[:space:]]*"[a-z_]*"' "$body" | head -n 1 |
      sed 's/.*"\([a-z_]*\)"$/\1/')"
    rm -f "$body"
    if [[ -z "$status" ]]; then
      echo "none"
    elif [[ "$status" != "completed" ]]; then
      echo "running"
    elif [[ "$conclusion" == "success" ]]; then
      echo "passed"
    else
      echo "failed:${conclusion:-no conclusion}"
    fi
  }

  # Returns 0 when the update may move to the commit, 1 when it must stay where it is
  ci_allows() {
    local sha="$1" short="${1:0:7}" started verdict elapsed readable=0 held=0
    if [[ -z "$CI_REPO" ]]; then
      CI_REPO="$(git config --get remote.origin.url 2>/dev/null | sed 's#/*$##' |
        sed -n 's#^.*github\.com[:/]\([^/]*/[^/]*\)$#\1#p')"
      CI_REPO="${CI_REPO%.git}"
    fi
    if [[ -z "$CI_REPO" ]]; then
      log "origin is not a GitHub repository; updating without a CI result"
      return 0
    fi
    if ! command -v curl >/dev/null 2>&1; then
      log "curl is not installed, so CI cannot be checked; updating without a CI result"
      return 0
    fi
    ci_held "$sha" && held=1
    started="$(date +%s)"
    while :; do
      verdict="$(ci_verdict "$sha")"
      elapsed=$(($(date +%s) - started))
      case "$verdict" in
        passed)
          rm -f "$CI_HOLD_FILE"
          alert_over ci_failed
          log "CI passed for $short"
          return 0
          ;;
        failed:*)
          ci_hold "$sha"
          # Once per commit: the timer comes back to the same red commit every half hour
          alert_once ci_failed "CI did not pass for $short (${verdict#failed:}), so the server stays on ${DEPLOYED:0:7}. A fix pushed to $BRANCH goes out by itself." "$sha"
          log "CI did not pass for $short (${verdict#failed:}); staying on ${DEPLOYED:0:7}." \
            "Push a fix, or set UPDATE_REQUIRE_CI=0 to update anyway"
          return 1
          ;;
        running)
          ((readable == 1)) || ci_hold "$sha"
          readable=1
          ;;
        none)
          if ((held == 1)); then
            log "No CI run is listed for $short now, but an earlier call saw one failed or" \
              "still running; staying on ${DEPLOYED:0:7}." \
              "Push a fix, or set UPDATE_REQUIRE_CI=0 to update anyway"
            return 1
          fi
          if ((elapsed >= CI_NO_RUN_GRACE || elapsed >= CI_WAIT)); then
            log "No CI run exists for $short; updating without a CI result"
            return 0
          fi
          ;;
        *)
          # Never read a result at all, in this call or an earlier one: behave as before
          # the check existed. Lost after a run was seen going: keep waiting for it rather
          # than update around it. Seen failed or going by an earlier call: stay.
          if ((held == 1 && readable == 0)); then
            log "Could not read the CI result for $short (${verdict#unknown:}), and an" \
              "earlier call saw its run failed or still running; staying on ${DEPLOYED:0:7}"
            return 1
          fi
          if ((readable == 0)); then
            log "Could not read the CI result for $short (${verdict#unknown:});" \
              "updating without it"
            return 0
          fi
          ;;
      esac
      if ((elapsed >= CI_WAIT)); then
        log "CI is still running for $short after ${elapsed}s; staying on ${DEPLOYED:0:7}" \
          "until the next call"
        return 1
      fi
      sleep "$CI_POLL"
    done
  }

  SELF_HEAL="$(setting UPDATE_SELF_HEAL 1)"
  REFRESH_GAP="$(setting UPDATE_REFRESH_GAP_SEC 21600)"
  [[ "$REFRESH_GAP" =~ ^[0-9]+$ ]] || REFRESH_GAP=21600
  CANARY_TIMEOUT="$(setting UPDATE_CANARY_TIMEOUT_SEC 600)"
  [[ "$CANARY_TIMEOUT" =~ ^[0-9]+$ ]] || CANARY_TIMEOUT=600
  ALERT_URL="$(setting ALERT_WEBHOOK_URL "")"
  # Set by the caller: the yt-dlp of an earlier build is to be kept, so no refresh is tried
  YTDLP_PINNED="${YTDLP_REFRESH:-}"
  # The day the daily check last ran, the yt-dlp a refresh was last tried for (and when),
  # and the check's own result, which the container writes
  DAY_FILE="$DATA_DIR/.daily_check_day"
  TRIED_FILE="$DATA_DIR/.ytdlp_refresh_tried"
  CANARY_FILE="$DATA_DIR/canary.json"
  # 1 while this call rebuilds the running commit for a newer yt-dlp, not for a new commit
  REFRESH=0
  REFRESH_WHY=""
  REFRESH_LATEST=""
  # yt-dlp's nightly builds: tried while YouTube fails and no newer release is out
  NIGHTLY="$(setting UPDATE_YTDLP_NIGHTLY 1)"
  # "nightly <version>" while the server keeps a nightly build that made the check pass
  CHANNEL_FILE="$DATA_DIR/.ytdlp_channel"
  # "nightly" while this call's refresh is to a nightly build, which stays only if the
  # check passes on it
  REFRESH_CHANNEL=""

  # One line to the owner's phone. The address can hold a bot's token, so it is never logged
  send_alert() {
    [[ -n "$ALERT_URL" ]] || return 0
    if ! command -v curl >/dev/null 2>&1; then
      log "curl is not installed, so the alert was not sent"
      return 0
    fi
    local text="Karaoke Studio: $1"
    local -a body
    if [[ "$ALERT_URL" =~ ^https://api\.telegram\.org/ ]]; then
      body=(--data-urlencode "text=$text")
    else
      body=(-H 'Content-Type: text/plain; charset=utf-8' --data-binary "$text")
    fi
    curl --silent --fail --max-time 15 --output /dev/null "${body[@]}" "$ALERT_URL" 9>&- ||
      log "Could not send the alert"
  }

  # Runs a command in the service's container, for at most UPDATE_CANARY_TIMEOUT_SEC
  in_container() {
    if command -v timeout >/dev/null 2>&1; then
      timeout "$CANARY_TIMEOUT" "${COMPOSE[@]}" exec -T "$SERVICE" "$@" 9>&-
    else
      "${COMPOSE[@]}" exec -T "$SERVICE" "$@" 9>&-
    fi
  }

  # The YouTube and lyrics check, in the container; it writes canary.json and alerts the
  # owner itself. Returns its exit status (0 passed, 1 failed, anything else: did not run)
  run_canary() {
    local out status=0
    log "Checking YouTube and the lyric lookup from the server"
    out="$(in_container python -m backend.tools.canary 2>&1)" || status=$?
    [[ -z "$out" ]] || printf '%s\n' "$out" | tail -n 8 | sed 's/^/    | /'
    { printf '%s\n' "$(date +%F)" >"$DAY_FILE.tmp" && mv "$DAY_FILE.tmp" "$DAY_FILE"; } \
      2>/dev/null || log "Could not write $DAY_FILE"
    case "$status" in
      0) log "The check passed" ;;
      1) log "The check failed; looking for a newer yt-dlp on every call until it passes" ;;
      *) log "The check could not run (exit $status)" ;;
    esac
    return "$status"
  }

  youtube_failing_now() {
    [[ -f "$JOBS_FILE" ]] || return 1
    local written now
    written="$(stat -c %Y "$JOBS_FILE" 2>/dev/null || echo 0)"
    now="$(date +%s)"
    ((now - written <= STALE)) || return 1
    grep -q '"youtube_failing":[[:space:]]*true' "$JOBS_FILE"
  }

  canary_failing() {
    [[ -f "$CANARY_FILE" ]] && grep -q '"ok":[[:space:]]*false' "$CANARY_FILE"
  }

  # Prints "<installed> <latest>" and returns 0 when PyPI has a newer yt-dlp than the
  # container's; returns 1 when it has not or cannot say. With --nightly the newest counts
  # yt-dlp's nightly builds too
  newer_ytdlp() {
    local out word installed latest
    out="$(in_container python -m backend.tools.canary --newer-yt-dlp "$@" 2>/dev/null)" || return 1
    read -r word installed latest <<<"$(printf '%s\n' "$out" | tail -n 1)"
    [[ "$word" == "newer" && -n "$installed" && -n "$latest" ]] || return 1
    printf '%s %s\n' "$installed" "$latest"
  }

  # The nightly build the server keeps ("" when it runs releases)
  kept_nightly() {
    local word version
    [[ -f "$CHANNEL_FILE" ]] || return 0
    read -r word version <"$CHANNEL_FILE" || true
    [[ "$word" == "nightly" && -n "$version" ]] || return 0
    printf '%s\n' "$version"
  }

  # Whether builds still install nightly builds: a nightly is kept, and PyPI's newest
  # release is older than it (or cannot be asked for). A release as new as the kept nightly
  # holds its fix, so the server goes back to releases
  nightly_still_wanted() {
    local kept out word installed latest
    kept="$(kept_nightly)"
    [[ -n "$kept" ]] || return 1
    out="$(in_container python -m backend.tools.canary --newer-yt-dlp 2>/dev/null)" || return 0
    read -r word installed latest <<<"$(printf '%s\n' "$out" | tail -n 1)"
    [[ ("$word" == "newer" || "$word" == "current") && -n "$latest" ]] || return 0
    if [[ "$(printf '%s\n%s\n' "$kept" "$latest" | sort -V | tail -n 1)" == "$latest" ]]; then
      log "yt-dlp $latest is out, as new as the nightly build $kept; back to its releases"
      rm -f "$CHANNEL_FILE"
      return 1
    fi
    return 0
  }

  # Whether a refresh to this yt-dlp was tried less than UPDATE_REFRESH_GAP_SEC ago (pip may
  # not have reached PyPI, or the new container did not come up)
  refresh_tried_recently() {
    local when version
    [[ -f "$TRIED_FILE" ]] || return 1
    read -r when version <"$TRIED_FILE" || true
    [[ "$when" =~ ^[0-9]+$ && "$version" == "$1" ]] || return 1
    (($(date +%s) - when < REFRESH_GAP))
  }

  # With nothing new on main: returns 0 (REFRESH_WHY and REFRESH_LATEST set) when a newer
  # yt-dlp should be built in now; runs the day's check when no refresh is due
  self_heal_wanted() {
    [[ "$SELF_HEAL" != "0" ]] || return 1
    local due=0 trouble="" pair installed latest
    [[ "$(head -n 1 "$DAY_FILE" 2>/dev/null || true)" == "$(date +%F)" ]] || due=1
    if youtube_failing_now; then
      trouble="YouTube is failing on the server"
    elif canary_failing; then
      trouble="the last YouTube check failed"
    fi
    ((due == 1)) || [[ -n "$trouble" ]] || return 1
    if [[ -n "$YTDLP_PINNED" ]]; then
      log "YTDLP_REFRESH is set, so yt-dlp is kept as it was built"
    elif pair="$(newer_ytdlp)"; then
      read -r installed latest <<<"$pair"
      if refresh_tried_recently "$latest"; then
        log "A refresh to yt-dlp $latest was tried less than ${REFRESH_GAP}s ago; not yet again"
      else
        REFRESH_LATEST="$latest"
        REFRESH_WHY="yt-dlp $latest is out (the server runs $installed)${trouble:+, and $trouble}"
        return 0
      fi
    elif [[ -n "$trouble" && "$NIGHTLY" != "0" ]] && pair="$(newer_ytdlp --nightly)"; then
      # No newer release, and YouTube fails: the fix may be in the nightly build already
      read -r installed latest <<<"$pair"
      if refresh_tried_recently "$latest"; then
        log "${trouble^}; yt-dlp's nightly build $latest was tried less than ${REFRESH_GAP}s ago"
      else
        REFRESH_LATEST="$latest"
        REFRESH_CHANNEL="nightly"
        REFRESH_WHY="$trouble and there is no newer release, so yt-dlp's nightly build $latest is tried (the server runs $installed)"
        return 0
      fi
    elif [[ -n "$trouble" ]]; then
      log "${trouble^}, and there is no newer yt-dlp yet"
    fi
    if ((due == 1)); then
      run_canary || true
    fi
    return 1
  }

  # The server writes its job report every few seconds. One that stopped being written
  # while its container exists is a server that hangs or keeps dying, which nothing else
  # tells the owner: the server cannot say so itself
  SERVER_QUIET=300
  if [[ -f "$JOBS_FILE" && -n "$(service_container)" ]]; then
    QUIET_FOR=$(($(date +%s) - $(stat -c %Y "$JOBS_FILE" 2>/dev/null || date +%s)))
    if ((QUIET_FOR > SERVER_QUIET)); then
      CONTAINER_NOW="$(container_state)"
      log "The server has not reported for $((QUIET_FOR / 60)) minutes" \
        "(its container: ${CONTAINER_NOW:-unknown})"
      alert_once server_quiet "The server has not reported for $((QUIET_FOR / 60)) minutes (its container: ${CONTAINER_NOW:-unknown}). It may be hanging or failing to start; its log is in the data folder's logs/."
    else
      alert_over server_quiet
    fi
  fi

  # --tags: a release tag on the new commit must be here for the server's `git describe`.
  # A fetch that fails ends the run, as before, but no longer without a word: the second
  # run in a row that cannot fetch alerts, since one failure is usually the network
  FETCH_FAILS_FILE="$DATA_DIR/.update_fetch_fails"
  if ! git fetch --quiet --tags origin "$BRANCH"; then
    FETCH_FAILS=0
    [[ -f "$FETCH_FAILS_FILE" ]] && FETCH_FAILS="$(head -n 1 "$FETCH_FAILS_FILE" 2>/dev/null || echo 0)"
    [[ "$FETCH_FAILS" =~ ^[0-9]+$ ]] || FETCH_FAILS=0
    FETCH_FAILS=$((FETCH_FAILS + 1))
    { printf '%s\n' "$FETCH_FAILS" >"$FETCH_FAILS_FILE"; } 2>/dev/null || true
    log "git fetch failed ($FETCH_FAILS in a row); the server keeps running what it has"
    if ((FETCH_FAILS >= 2)); then
      alert_once fetch "The updater cannot fetch from the repository ($FETCH_FAILS runs in a row), so no update can arrive. The server keeps running what it has."
    fi
    exit 1
  fi
  rm -f "$FETCH_FAILS_FILE"
  alert_over fetch
  LOCAL="$(git rev-parse HEAD)"
  REMOTE="$(git rev-parse "origin/$BRANCH")"
  DEPLOYED=""
  [[ -f "$DEPLOYED_FILE" ]] && DEPLOYED="$(head -n 1 "$DEPLOYED_FILE" 2>/dev/null || true)"
  if [[ ! "$DEPLOYED" =~ ^[0-9a-f]{40}$ ]]; then
    # No record yet (the first run of this version of the script): the container is taken
    # to run the checkout's commit, and that is written down before the checkout moves
    DEPLOYED="$LOCAL"
    record_deployed "$DEPLOYED"
  fi
  if [[ "$DEPLOYED" == "$REMOTE" && "$FORCE" -eq 0 ]]; then
    if ! self_heal_wanted; then
      log "Already at ${DEPLOYED:0:7}; nothing to update"
      exit 0
    fi
    REFRESH=1
    log "Refreshing yt-dlp on ${DEPLOYED:0:7}: $REFRESH_WHY"
  fi
  FAILED=""
  [[ -f "$FAILED_FILE" ]] && FAILED="$(head -n 1 "$FAILED_FILE" 2>/dev/null || true)"
  if [[ "$FAILED" == "$REMOTE" && "$FORCE" -eq 0 && "$REFRESH" -eq 0 ]]; then
    log "${REMOTE:0:7} did not come up when it was last tried; staying on ${DEPLOYED:0:7}" \
      "until a newer commit arrives. --force tries it again"
    exit 0
  fi
  if [[ "$LOCAL" == "$REMOTE" && "$DEPLOYED" != "$REMOTE" ]]; then
    log "The checkout is at ${LOCAL:0:7} but the running container was built from" \
      "${DEPLOYED:0:7} (an earlier build or restart did not finish); trying again"
  fi
  # Only a move to another commit is checked: a forced rebuild of the running one is not
  if [[ "$LOCAL" != "$REMOTE" && "$REQUIRE_CI" != "0" && "$REFRESH" -eq 0 ]]; then
    ci_allows "$REMOTE" || exit 0
    # A release tag created while CI ran (best effort: the commit is already here)
    git fetch --quiet --tags origin "$BRANCH" || true
  fi
  # A karaoke night is on: a restart would stop the song in the room, so the update is left
  # for a later run (this script runs again on its timer). --force waits too; only
  # --force-during-show goes ahead.
  if ((DURING_SHOW == 0)) && show_is_on; then
    log "A show is on; leaving the update to ${REMOTE:0:7} for a later run"
    wait_for_the_show
    exit 0
  fi
  rm -f "$FORCE_PENDING_FILE"
  if ((REFRESH)); then
    log "Rebuilding ${DEPLOYED:0:7} with yt-dlp $REFRESH_LATEST"
    { printf '%s %s\n' "$(date +%s)" "$REFRESH_LATEST" >"$TRIED_FILE.tmp" &&
      mv "$TRIED_FILE.tmp" "$TRIED_FILE"; } 2>/dev/null || log "Could not write $TRIED_FILE"
  else
    log "Updating ${DEPLOYED:0:7} -> ${REMOTE:0:7}"
  fi
  # The commit that was checked, even if the branch moved on meanwhile
  git reset --hard --quiet "$REMOTE"

  trap 'status=$?; rm -f "$DRAIN_FILE"; finish "$status"' EXIT

  make_room_to_build
  keep_running_image
  log "Building the new image; the running container keeps serving"
  # The day, as a build argument: the image's yt-dlp layer is built again when it changes,
  # so every update installs the newest yt-dlp (YouTube changes under an old one). Set
  # YTDLP_REFRESH yourself to keep the copy an earlier build installed
  # A refresh needs a value the day's earlier build did not use, or Docker reuses the layer
  if ((REFRESH)); then
    export YTDLP_REFRESH="$(date +%F)-$(date +%H%M%S)"
  else
    export YTDLP_REFRESH="${YTDLP_REFRESH:-$(date +%F)}"
  fi
  # Releases, unless this refresh is to a nightly build or the server keeps one: a build
  # with releases alone would put back the yt-dlp that YouTube had stopped answering
  export YTDLP_CHANNEL=""
  if [[ "$REFRESH_CHANNEL" == "nightly" ]]; then
    export YTDLP_CHANNEL="nightly"
  elif [[ -z "$YTDLP_PINNED" ]] && nightly_still_wanted; then
    export YTDLP_CHANNEL="nightly"
    log "Building with yt-dlp's nightly builds: the server keeps $(kept_nightly) until a release as new is out"
  fi
  if ! compose build; then
    # Every later run builds again until one succeeds, so the alert is once per build that
    # fails: per commit, or per yt-dlp a refresh was for
    if ((REFRESH)); then
      alert_once build_failed "Rebuilding with yt-dlp $REFRESH_LATEST failed; the server keeps running ${DEPLOYED:0:7}." "yt-dlp $REFRESH_LATEST"
    else
      alert_once build_failed "The update to ${REMOTE:0:7} did not build; the server keeps running ${DEPLOYED:0:7}. Every run tries again, and this is said once." "$REMOTE"
    fi
    log "The build failed; the running container keeps serving"
    exit 1
  fi
  alert_over build_failed

  # The image took minutes to build, and a night may have begun meanwhile. Nothing has been
  # paused yet: the next run finds the image built and restarts then
  if ((DURING_SHOW == 0)) && show_is_on; then
    log "A show began while the image was built; leaving the restart for a later run"
    # A refresh that never reached the restart is tried again on the next call
    ((REFRESH == 0)) || rm -f "$TRIED_FILE"
    wait_for_the_show
    exit 0
  fi

  mkdir -p "$DATA_DIR"
  STARTED="$(date +%s)"
  printf '{"requested_at": %s, "deadline": %s}\n' "$STARTED" "$((STARTED + MAX_WAIT))" \
    >"$DRAIN_FILE.tmp"
  mv "$DRAIN_FILE.tmp" "$DRAIN_FILE"
  log "New jobs paused; waiting up to ${MAX_WAIT}s for running jobs to finish"

  # A count only counts once the server rewrote the file after the pause began, so a job
  # that passed the check just before the marker appeared is not missed
  REASON=""
  LAST_LOG=0
  while :; do
    NOW="$(date +%s)"
    ELAPSED=$((NOW - STARTED))
    if [[ ! -f "$JOBS_FILE" ]]; then
      REASON="the server does not report its jobs (older version?)"
      break
    fi
    WRITTEN="$(stat -c %Y "$JOBS_FILE" 2>/dev/null || echo 0)"
    if ((NOW - WRITTEN > STALE)); then
      REASON="the server has not reported its jobs for $((NOW - WRITTEN))s"
      break
    fi
    COUNT="$(sed -n 's/.*"count":[[:space:]]*\([0-9][0-9]*\).*/\1/p' "$JOBS_FILE")"
    if ((WRITTEN > STARTED)) && [[ "$COUNT" == "0" ]]; then
      REASON="no jobs are running"
      break
    fi
    # A night that began while jobs were waited for: its song is not a job to interrupt at
    # the limit. Leaving takes the pause off (the trap above); a later run restarts
    if ((DURING_SHOW == 0)) && show_is_on; then
      log "A show began while jobs were waited for; leaving the restart for a later run"
      ((REFRESH == 0)) || rm -f "$TRIED_FILE"
      wait_for_the_show
      exit 0
    fi
    if ((ELAPSED >= MAX_WAIT)); then
      REASON="waited ${ELAPSED}s, the limit; ${COUNT:-some} job(s) will be interrupted"
      break
    fi
    if ((NOW - LAST_LOG >= 60)); then
      log "Still waiting: ${COUNT:-?} job(s) running after ${ELAPSED}s"
      LAST_LOG="$NOW"
    fi
    sleep "$POLL"
  done

  log "Restarting: $REASON"
  # A start compose itself refuses (a port taken, a compose file it cannot read) may have
  # stopped the old container already, so it takes the way back too
  UP_FAILED=0
  note_health_before
  compose up -d || UP_FAILED=1
  # 1 when a nightly build came up and YouTube still fails with it: it does not stay
  NIGHTLY_REJECTED=0
  if ((UP_FAILED == 0)) && came_up; then
    if [[ "$REFRESH_CHANNEL" == "nightly" ]] && ! run_canary; then
      NIGHTLY_REJECTED=1
    else
      record_deployed "$REMOTE"
      rm -f "$FAILED_FILE"
      # The image this update replaced has only the name given to it above; removing that
      # name deletes it, instead of leaving one more unnamed image on the disk per update
      [[ -z "$OLD_IMAGE" ]] || docker_cli rmi "$ROLLBACK_IMAGE" >/dev/null 2>&1 || true
      if [[ "$REFRESH_CHANNEL" == "nightly" ]]; then
        # The check has just passed on it (above), so it stays, and later builds keep to
        # nightly builds until a release holds the fix
        { printf 'nightly %s\n' "$REFRESH_LATEST" >"$CHANNEL_FILE.tmp" &&
          mv "$CHANNEL_FILE.tmp" "$CHANNEL_FILE"; } 2>/dev/null ||
          log "Could not write $CHANNEL_FILE; the next update goes back to yt-dlp's releases"
        log "yt-dlp's nightly build $REFRESH_LATEST is kept on ${REMOTE:0:7}: the check passes with it"
        return 0
      fi
      if ((REFRESH)); then
        # A release was built in: the server is back on yt-dlp's releases
        rm -f "$CHANNEL_FILE"
        log "yt-dlp refreshed on ${REMOTE:0:7}"
      else
        log "Update to ${REMOTE:0:7} done"
      fi
      if [[ "$SELF_HEAL" != "0" ]]; then
        run_canary || true
      fi
      return 0
    fi
  fi

  if ((NIGHTLY_REJECTED)); then
    log "The check does not pass with yt-dlp's nightly build $REFRESH_LATEST either"
    if [[ -z "$OLD_IMAGE" ]]; then
      log "There is no earlier image to go back to; the nightly build stays, unkept:" \
        "the next update builds with yt-dlp's releases"
      exit 0
    fi
    log "Going back to the image from before it"
    BAD_IMAGE="$(docker_cli inspect --format '{{.Image}}' "$(service_container)" 2>/dev/null)" ||
      BAD_IMAGE=""
  elif ((UP_FAILED)); then
    # Nothing says the commit is at fault, so it is not marked: the next call tries it again
    log "Compose could not start ${REMOTE:0:7}"
    if [[ -z "$OLD_IMAGE" ]]; then
      log "There is no earlier image to go back to; the next call tries again"
      exit 1
    fi
    log "Going back to ${DEPLOYED:0:7}"
    # The container may still be the old one, so its image is not one to remove
    BAD_IMAGE=""
  else
    log "${REMOTE:0:7} did not come up: $HEALTH_NOTE. The container's last lines:"
    show_container_log
    if ((WAS_UNHEALTHY)) && ((HEALTH_DIED == 0)); then
      # It runs and fails the health check the old version failed too: going back would
      # change nothing, and marking the commit failed would hold a good one back
      record_deployed "$REMOTE"
      rm -f "$FAILED_FILE"
      [[ -z "$OLD_IMAGE" ]] || docker_cli rmi "$ROLLBACK_IMAGE" >/dev/null 2>&1 || true
      log "The server was not healthy before this update either, so ${REMOTE:0:7} stays." \
        "Its log and GET /api/health say what is wrong"
      send_alert "The server was not healthy before the update to ${REMOTE:0:7} and is not after it ($HEALTH_NOTE). The update stays; GET /api/health and the server's log say what is wrong."
      exit 1
    fi
    if [[ -z "$OLD_IMAGE" ]]; then
      # Nothing ran before it, so it is what is deployed, such as it is
      record_deployed "$REMOTE"
      log "There is no earlier image to go back to; the container is left as it is"
      send_alert "${REMOTE:0:7} did not come up ($HEALTH_NOTE), and there is no earlier image to go back to."
      exit 1
    fi
    # A refresh rebuilt the running commit: the commit is not at fault, only that build
    if ((REFRESH == 0)); then
      { printf '%s\n' "$REMOTE" >"$FAILED_FILE.tmp" && mv "$FAILED_FILE.tmp" "$FAILED_FILE"; } \
        2>/dev/null || log "Could not write $FAILED_FILE; the next call will try ${REMOTE:0:7} again"
    fi
    log "Going back to ${DEPLOYED:0:7}"
    BAD_IMAGE="$(docker_cli inspect --format '{{.Image}}' "$(service_container)" 2>/dev/null)" ||
      BAD_IMAGE=""
  fi
  # The old compose file with the old image: the new commit may have changed either
  if ! git reset --hard --quiet "$DEPLOYED"; then
    log "Could not move the checkout back to ${DEPLOYED:0:7}; going back with the files as they are"
  fi
  if ! docker_cli tag "$ROLLBACK_IMAGE" "$OLD_IMAGE" >/dev/null; then
    log "Could not put the old image back; the container is left as it is"
    exit 1
  fi
  if ! compose up -d; then
    log "Could not start the old version again"
    send_alert "${REMOTE:0:7} did not come up, and the old version ${DEPLOYED:0:7} could not be started again. The server is down."
    exit 1
  fi
  # The image that did not come up has no name now and no container; a fix builds its own
  [[ -z "$BAD_IMAGE" ]] || docker_cli rmi "$BAD_IMAGE" >/dev/null 2>&1 || true
  if came_up; then
    if ((NIGHTLY_REJECTED)); then
      # Not a failed run: the nightly was tried and was no better. The next one is tried
      # when it is out (or this one again after UPDATE_REFRESH_GAP_SEC)
      log "Back on the image from before the nightly build. YouTube still fails here;" \
        "the next nightly build is tried when it is out"
      exit 0
    fi
    if ((REFRESH)); then
      send_alert "Rebuilding with yt-dlp $REFRESH_LATEST did not come up${HEALTH_NOTE:+ ($HEALTH_NOTE)}; back on the old image."
    else
      send_alert "The update to ${REMOTE:0:7} did not come up${HEALTH_NOTE:+ ($HEALTH_NOTE)}; back on ${DEPLOYED:0:7}."
    fi
    if ((UP_FAILED)); then
      log "Back on ${DEPLOYED:0:7}, which is serving again. The next call tries ${REMOTE:0:7} again"
    else
      log "Back on ${DEPLOYED:0:7}, which is serving again. ${REMOTE:0:7} is left alone until a" \
        "newer commit arrives or --force asks for it"
    fi
  else
    log "The old version did not come up either: $HEALTH_NOTE. The container's last lines:"
    show_container_log
    send_alert "${REMOTE:0:7} did not come up, and the old version ${DEPLOYED:0:7} did not come back either ($HEALTH_NOTE). The server is down."
  fi
  exit 1
}

main "$@"
exit
