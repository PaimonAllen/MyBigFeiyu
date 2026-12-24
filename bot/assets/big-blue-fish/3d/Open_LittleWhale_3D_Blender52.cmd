@echo off
setlocal
set "HERE=%~dp0"
set "BLEND=%HERE%LittleWhale_V39.blend"
set "VIEWPY=%HERE%..\..\..\..\scripts\open-little-whale-3d.py"
set "BLENDER=%HERE%..\..\..\..\runtime\blender-5.2.3-windows-x64\blender.exe"
if not exist "%BLEND%" (
  echo LittleWhale_V39.blend not found. Run: node scripts\fetch-little-whale-3d.mjs
  pause
  exit /b 1
)
if exist "%BLENDER%" (
  start "" "%BLENDER%" "%BLEND%" --python "%VIEWPY%"
  exit /b 0
)
where blender >nul 2>nul
if not errorlevel 1 (
  start "" blender "%BLEND%" --python "%VIEWPY%"
  exit /b 0
)
echo Blender 5.2 LTS not found. Please open the file with Blender 5.2 LTS:
echo   %BLEND%
echo Then switch viewport shading to Rendered (Z - Rendered) or press F12.
pause
