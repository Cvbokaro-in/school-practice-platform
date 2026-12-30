@echo off
rem Creates the demo students the bots sign in with. Needs the service key from the server's .env on the school PC.
cd /d "%~dp0"
set /p SUPABASE_SERVICE_ROLE_KEY=Paste SUPABASE_SERVICE_ROLE_KEY: 
set /p BOTS=How many demo students [200]: 
if "%BOTS%"=="" set BOTS=200
python loadtest.py setup --bots %BOTS%
set SUPABASE_SERVICE_ROLE_KEY=
pause
