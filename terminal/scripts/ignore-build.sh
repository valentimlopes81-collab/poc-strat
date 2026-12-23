#!/usr/bin/env bash
# Vercel "Ignored Build Step": exit 0 = skip the deployment, exit 1 = build.
# Skips when only terminal/public/data changed since the last good deployment
# (the site reads those files straight from GitHub).
#
# Vercel clones only the last 10 commits, so after a few data commits the last
# good deployment is no longer in the clone. git then exits with 128, which
# Vercel reports as a failed deployment. Fetch that commit, and if it still
# cannot be found, build: never exit with anything but 0 or 1.
prev="${VERCEL_GIT_PREVIOUS_SHA:-}"
if [ -z "$prev" ]; then
  echo "sem deployment anterior: constrói"
  exit 1
fi
if ! git cat-file -e "$prev^{commit}" 2>/dev/null; then
  repo="https://github.com/${VERCEL_GIT_REPO_OWNER:-valentimlopes81-collab}/${VERCEL_GIT_REPO_SLUG:-poc-strat}.git"
  GIT_TERMINAL_PROMPT=0 timeout 60 git fetch -q --depth=1 "$repo" "$prev" 2>/dev/null
fi
if ! git cat-file -e "$prev^{commit}" 2>/dev/null; then
  echo "commit $prev indisponível: constrói"
  exit 1
fi
if git diff --quiet "$prev" HEAD -- . ':(exclude)public/data'; then
  echo "só mudaram dados: sem deployment"
  exit 0
fi
echo "o código mudou: constrói"
exit 1
