#!/usr/bin/env bash
set -euo pipefail

readonly PUSH_ATTEMPT_COUNT=3

if [ -z "${DEFAULT_BRANCH:-}" ]; then
  echo "::error::DEFAULT_BRANCH is not set"
  exit 1
fi

git status
git add -A

if git diff --staged --quiet; then
  echo "No changes to commit"
  exit 0
fi

git commit -m "autogen: release"

for attempt in $(seq 1 "$PUSH_ATTEMPT_COUNT"); do
  if git pull --rebase origin "$DEFAULT_BRANCH"; then
    if git push origin "$DEFAULT_BRANCH"; then
      exit 0
    fi
  else
    if [ -d "$(git rev-parse --git-path rebase-merge)" ] || [ -d "$(git rev-parse --git-path rebase-apply)" ]; then
      git rebase --abort
    fi
  fi
  echo "Push attempt ${attempt} of ${PUSH_ATTEMPT_COUNT} failed"
done

echo "::error::Failed to push the release commit to ${DEFAULT_BRANCH} after ${PUSH_ATTEMPT_COUNT} attempts"
exit 1
