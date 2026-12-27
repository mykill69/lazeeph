@echo off
rem LazeePH face check service (local test). Keep this window open while testing rider sign-up.
cd /d "%~dp0"
set FACE_DEBUG=1
.venv\Scripts\python.exe face_service.py
