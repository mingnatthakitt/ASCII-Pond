#!/bin/bash
# Copies extension/ into the Safari app, builds and signs it: build/AsciiPond.app
set -euo pipefail
cd "$(dirname "$0")"
rsync -a --delete --exclude '.*' extension/ "AsciiPond/AsciiPond Extension/Resources/"
# the team that owns this Mac's Apple Development certificate
TEAM=$(security find-certificate -c "Apple Development" -p | openssl x509 -noout -subject -nameopt multiline | awk -F' = ' '/organizationalUnitName/{print $2; exit}')
[ -n "$TEAM" ] || { echo "No Apple Development certificate found. Sign in under Xcode > Settings > Accounts."; exit 1; }
DERIVED="$HOME/Library/Developer/Xcode/DerivedData/AsciiPond-build"
xcodebuild -quiet -project AsciiPond/AsciiPond.xcodeproj -scheme AsciiPond -configuration Release -destination 'generic/platform=macOS' \
  -derivedDataPath "$DERIVED" CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY="Apple Development" DEVELOPMENT_TEAM="$TEAM" PROVISIONING_PROFILE_SPECIFIER="" build
mkdir -p build
rsync -a --delete "$DERIVED/Build/Products/Release/AsciiPond.app" build/
# leave only one copy, so Safari cannot register the wrong one
rm -rf "$DERIVED/Build/Products/Release/AsciiPond.app"
codesign --verify --deep --strict build/AsciiPond.app
# Xcode only bundles the files its project lists: a new one in extension/ has to be added there too
diff -r -x '.*' extension "build/AsciiPond.app/Contents/PlugIns/AsciiPond Extension.appex/Contents/Resources" ||
  { echo "The app does not match extension/. Add any missing file to the AsciiPond Extension target in Xcode."; exit 1; }
echo "Built build/AsciiPond.app"
