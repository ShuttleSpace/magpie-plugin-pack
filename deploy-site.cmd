@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy-site.ps1" %*
exit /b %ERRORLEVEL%
