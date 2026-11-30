@echo off
chcp 65001 >nul
rem 어두운 역 제작 도구함: 게임 서버(8512)를 켜고 도구함을 연다. (서버가 이미 켜져 있으면 그대로 사용)
rem 도구함 안에서 "data 폴더 연결" 로 v4\data 를 고르면 저장이 그 자리에 바로 쓴다.
cd /d "%~dp0"
start "dark-station-server" /min python -m http.server 8512 --bind 127.0.0.1
timeout /t 1 /nobreak >nul
start "" chrome --app=http://localhost:8512/v4/studio/ || start "" msedge --app=http://localhost:8512/v4/studio/
