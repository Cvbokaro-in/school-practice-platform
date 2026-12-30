@echo off
rem Deletes every demo student (loadbot...@example.com) and the saved password.
cd /d "%~dp0"
set /p SUPABASE_SERVICE_ROLE_KEY=Paste SUPABASE_SERVICE_ROLE_KEY: 
python loadtest.py cleanup
set SUPABASE_SERVICE_ROLE_KEY=
pause
