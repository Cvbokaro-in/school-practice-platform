@echo off
rem Logged-out visitors on the home page: starts at 1, adds one every 2 seconds. Close this window or press Ctrl+C to stop.
cd /d "%~dp0"
python loadtest.py --ramp 2 %*
pause
