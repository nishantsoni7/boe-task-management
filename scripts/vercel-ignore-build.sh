#!/bin/sh
# Vercel "Ignored Build Step" (vercel.json ignoreCommand).
# Exit 0 = skip this build, exit 1 = build. Any doubt about production = build.
# Each build is billed by the CPU minute; November 2026 was 1,514 builds.

# 1. Preview builds are on request only (owner, 3 Dec 2026: "I rarely check it").
#    Two of three builds were previews, and most pull requests merged about
#    7 minutes after their last one. To get a preview, push a commit whose
#    message contains [preview], e.g.
#      git commit --allow-empty -m "[preview] try it" && git push
if [ "$VERCEL_ENV" = "preview" ]; then
  case "$VERCEL_GIT_COMMIT_MESSAGE" in
    *"[preview]"*) exit 1 ;;
  esac
  echo "Preview builds are on request: no [preview] in the commit message, build skipped."
  exit 0
fi

# 2. Production: skip when nothing outside docs/ and *.md changed since the
#    last successful deployment. The app that would be built is the one
#    already live (193 of 517 merges in Nov 2026 were docs only).
base="$VERCEL_GIT_PREVIOUS_SHA"
[ -n "$base" ] && git cat-file -e "$base^{commit}" 2>/dev/null || exit 1

# 3. A Redeploy rebuilds the commit already live, so step 2 would always skip it and a new or changed
#    Vercel environment variable could never take effect (19 Dec 2026, ERP_STOCK_FEED_KEY). Always build it.
if [ "$base" = "$VERCEL_GIT_COMMIT_SHA" ]; then
  echo "Redeploy of the live commit: building so new environment variables apply."
  exit 1
fi

if git diff --quiet "$base" HEAD -- . ':(exclude)docs' ':(exclude)*.md'; then
  echo "Only docs/ and *.md changed since $base: build skipped."
  exit 0
fi
exit 1
