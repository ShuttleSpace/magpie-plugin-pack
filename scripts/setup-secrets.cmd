@echo off
chcp 65001 >nul
node "%~dp0setup-secrets.mjs" %*
exit /b %ERRORLEVEL%
