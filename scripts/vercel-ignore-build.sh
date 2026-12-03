#!/bin/sh
# Vercel "Ignored Build Step" (vercel.json ignoreCommand).
# Exit 0 = skip this build, exit 1 = build. Any doubt = build.
#
# Skips a build when nothing outside docs/ and *.md changed: the app that
# would be built is byte-for-byte the one already deployed, and each build
# is billed by the CPU minute (193 of 517 merges in Nov 2026 were docs only).

# Vercel only: the --depth=1 fetch below would make a full local clone shallow
# (undo with `git fetch --unshallow origin`).
[ -n "$VERCEL" ] || { echo "Not on Vercel: nothing to decide."; exit 1; }

base="$VERCEL_GIT_PREVIOUS_SHA" # last successful deployment of this branch

if [ -z "$base" ] || ! git cat-file -e "$base^{commit}" 2>/dev/null; then
  # First build of a branch, or the base is outside Vercel's shallow clone.
  # main always builds then; a branch is compared with main as it is now.
  [ "$VERCEL_GIT_COMMIT_REF" = "main" ] && exit 1
  git fetch --quiet --depth=1 origin main 2>/dev/null || exit 1
  base=FETCH_HEAD
fi

if git diff --quiet "$base" HEAD -- . ':(exclude)docs' ':(exclude)*.md'; then
  echo "Only docs/ and *.md changed since $base: build skipped."
  exit 0
fi
exit 1
