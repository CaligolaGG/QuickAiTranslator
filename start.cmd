@echo off
start "Quick AI Translator" /min powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"
