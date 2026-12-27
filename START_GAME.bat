@echo off
rem APEX VELOCITY launcher - opens the built game in your default browser
cd /d "%~dp0"
if exist "dist\index.html" (
  start "" "dist\index.html"
) else (
  echo Build not found. Run "npm install" then "npm run build" first.
  pause
)
