@echo off
chcp 65001 >nul
node "%~dp0deploy-site.mjs" --target both %*
exit /b %ERRORLEVEL%
