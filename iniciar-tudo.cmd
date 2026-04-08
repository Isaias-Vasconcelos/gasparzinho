@echo off
setlocal

cd /d "%~dp0"

echo ==========================================
echo Iniciando projeto (backend + frontend)...
echo ==========================================
echo.

if not exist "backend\package.json" (
  echo [ERRO] Pasta backend nao encontrada nesta raiz.
  pause
  exit /b 1
)

if not exist "frontend\package.json" (
  echo [ERRO] Pasta frontend nao encontrada nesta raiz.
  pause
  exit /b 1
)

start "Bot - Backend" cmd /k "cd /d \"%~dp0backend\" && npm start"
start "Bot - Frontend" cmd /k "cd /d \"%~dp0frontend\" && npm run dev"

echo.
echo Duas janelas foram abertas.
echo Frontend: http://localhost:5173
echo Backend : http://localhost:3001
echo.
echo Dica: aguarde alguns segundos e abra o link do frontend no navegador.

endlocal
