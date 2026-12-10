@echo off
rem Inicia el servidor del plano en su propia ventana (no depende de Claude Code ni de otra terminal).
rem Deja esta ventana abierta mientras trabajas; ciérrala para apagar el servidor.
title Plano 2D y 3D - servidor
cd /d "%~dp0"
if not exist node_modules (
  echo Instalando dependencias por primera vez...
  call npm install
)
echo.
echo   Plano editable y modelo 3D
echo   Abre en el navegador la direccion que aparece abajo (normalmente http://127.0.0.1:5173).
echo   Los cambios se guardan en data\plano.json (copias en data\historial).
echo   Deja esta ventana abierta mientras trabajas.
echo.
call npm run dev
pause
