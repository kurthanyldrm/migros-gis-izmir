@echo off
title Izmir GIS Command - yerel sunucu
cd /d "%~dp0"

set PY=
where python >nul 2>&1 && set PY=python
if "%PY%"=="" (where py >nul 2>&1 && set PY=py)

if "%PY%"=="" (
  echo.
  echo Python bulunamadi. index.html dosyasini dogrudan cift tiklayarak da acabilirsiniz.
  echo.
  start "" "%~dp0index.html"
  pause
  exit /b
)

echo Yerel sunucu baslatiliyor: http://127.0.0.1:8777
start "" "http://127.0.0.1:8777/index.html"
%PY% -m http.server 8777 --bind 127.0.0.1
