#!/usr/bin/env bash
# Creates the GitHub repo, pushes, sets topics, opens the issues in ISSUES.md
# and publishes v1.0.0. Run once, by hand, with gh logged in as vinay-tr.
set -euo pipefail
cd "$(dirname "$0")"

OWNER=vinay-tr
REPO=$OWNER/clamp-zoom-check
TAG=v1.0.0

die() { echo "publish.sh: $*" >&2; exit 1; }

[ "$(gh api user --jq .login)" = "$OWNER" ] || die "gh is not logged in as $OWNER"
[ "$(git branch --show-current)" = main ] || die "not on main"
[ -z "$(git status --porcelain)" ] || die "there are uncommitted changes"
if gh repo view "$REPO" >/dev/null 2>&1; then die "$REPO already exists"; fi
npm test

gh repo create "$REPO" --public --source . --remote origin --push \
  --description "Find CSS font sizes that cannot reach 200% zoom (WCAG 1.4.4)"
gh repo edit "$REPO" --add-topic css,accessibility,wcag,clamp,fluid-typography

# SECURITY.md points people here.
gh api -X PUT "repos/$REPO/private-vulnerability-reporting" ||
  echo "Turn on private vulnerability reporting by hand in the repo settings." >&2

title=''
body=''
create_issue() {
  [ -n "$title" ] || return 0
  gh issue create --repo "$REPO" --title "$title" --body "$body"
}
while IFS= read -r line || [ -n "$line" ]; do
  if [[ $line == '## '* ]]; then
    create_issue
    title=${line#'## '}
    body=''
  elif [ -n "$title" ]; then
    [ -z "$body" ] && [ -z "$line" ] || body+=$line$'\n'
  fi
done < ISSUES.md
create_issue

gh release create "$TAG" --repo "$REPO" --target main --title "$TAG" \
  --notes "First release. Checks font-size and font in plain CSS files for WCAG 1.4.4 at viewport widths from 320px to 1920px."
echo "Done: https://github.com/$REPO"
