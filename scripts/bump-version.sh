#!/usr/bin/env bash
# 배포할 때마다 실행: 새 버전 번호를 version.json, index.html(파일 주소 ?v=), app.js(APP_VERSION)에 넣음
# → 열려 있는 앱이 새 버전을 알아채고 스스로 새로 불러옴 (GitHub Pages 10분 캐시 우회)
set -euo pipefail
cd "$(dirname "$0")/.."
V=$(date -u +%Y%m%d%H%M%S)
printf '{ "v": "%s" }\n' "$V" > version.json
sed -i -E "s/(styles\.css|config\.js|app\.js)(\?v=[0-9]+)?\"/\1?v=$V\"/g" index.html
sed -i -E "s/const APP_VERSION = '[0-9]*';/const APP_VERSION = '$V';/" app.js
echo "version $V"
