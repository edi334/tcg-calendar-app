#!/bin/bash
# Downloads the latest finished production APK from EAS into apk/, where the
# Docker build picks it up. EAS deletes builds after 30 days, so the image
# carries its own copy. Run by deploy/deploy.sh before every downloads build;
# needs `eas login` (or EXPO_TOKEN) on this machine.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p apk

BUILD=$(cd eas-project && npx --yes eas-cli@latest build:list -p android -e production --status finished --limit 1 --json --non-interactive | jq -e '.[0]')
ID=$(jq -r .id <<<"$BUILD")

if [ -f apk/app.apk ] && [ "$(jq -r .id apk/build.json 2>/dev/null)" = "$ID" ]; then
  echo "Already have the latest build ($ID)"
  exit 0
fi

echo "Downloading build $(jq -r .appBuildVersion <<<"$BUILD") ($ID)"
curl -fL --retry 3 -sS -o apk/app.apk.part "$(jq -r .artifacts.buildUrl <<<"$BUILD")"
# Catches a truncated download or an error page before it gets published.
unzip -tqq apk/app.apk.part
unzip -l apk/app.apk.part AndroidManifest.xml >/dev/null

rm -f apk/build.json
mv apk/app.apk.part apk/app.apk
# Only what the page shows; the first line is enough of the commit message.
jq '{id, appVersion, appBuildVersion, createdAt, gitCommitHash, gitCommitMessage: ((.gitCommitMessage // "") | split("\n")[0])}' <<<"$BUILD" > apk/build.json
