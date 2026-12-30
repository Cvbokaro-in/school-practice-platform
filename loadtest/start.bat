@echo off
rem Bots sign in as demo students: starts at 1, adds one every 2 seconds. Close this window or press Ctrl+C to stop.
cd /d "%~dp0"
python loadtest.py --login --ramp 2 %*
pause
