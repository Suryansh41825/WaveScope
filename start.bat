@echo off
title WaveScope
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo WaveScope needs Node.js 18 or newer.
  echo Install it from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

node backend\index.js --open
if errorlevel 1 pause
