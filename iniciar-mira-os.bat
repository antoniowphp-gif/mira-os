@echo off
setlocal EnableExtensions
chcp 65001 >nul
title miraOS - preparar e iniciar (desktop dev)

cd /d "%~dp0"
if errorlevel 1 goto :failed

REM "iniciar-mira-os.bat instalar" -> instala e valida as dependencias, sem abrir o app
set "MODE=%~1"

echo.
echo ============================================================
echo  miraOS (MiraOS OSS) - dependencias + runtime + app desktop
echo ============================================================
echo.

REM ---------------------------------------------------------------
REM Node.js 24+ (o repo exige "node": ">=24")
REM ---------------------------------------------------------------
if defined NVM_SYMLINK if exist "%NVM_SYMLINK%\node.exe" set "PATH=%NVM_SYMLINK%;%PATH%"

where node.exe >nul 2>nul
if errorlevel 1 (
  echo ERRO: Node.js nao foi encontrado no PATH.
  echo Instale o Node.js 24 ^(https://nodejs.org^) e rode este arquivo de novo.
  goto :failed
)

set "NODE_MAJOR="
for /f "tokens=1 delims=." %%V in ('node --version') do set "NODE_MAJOR=%%V"
set "NODE_MAJOR=%NODE_MAJOR:v=%"
if not defined NODE_MAJOR goto :failed
if %NODE_MAJOR% LSS 24 (
  echo ERRO: este projeto exige Node.js 24 ou superior. Versao detectada:
  node --version
  goto :failed
)
echo [ok] Node.js:
node --version

REM ---------------------------------------------------------------
REM bun (packageManager do repo; usado por "npm run desktop:*")
REM ---------------------------------------------------------------
REM bun global instalado via npm expoe apenas bun.cmd / bun ^(sem .exe^)
where bun.cmd >nul 2>nul
if errorlevel 1 (
  echo.
  echo bun nao encontrado. Instalando bun globalmente via npm...
  call npm.cmd install -g bun
  if errorlevel 1 (
    echo ERRO: falha ao instalar o bun. Rode manualmente: npm i -g bun
    goto :failed
  )
)
echo [ok] bun:
REM "call" e obrigatorio: bun.cmd e um batch, e sem call ele encerraria este script
call bun.cmd --version

REM ---------------------------------------------------------------
REM 1/4 Dependencias do monorepo
REM node_modules\.bun so existe depois de um "bun install" concluido.
REM ---------------------------------------------------------------
if exist "node_modules\.bun" goto :deps_ok
echo.
echo [1/4] Instalando dependencias - primeira execucao, demora alguns minutos...
call npm.cmd run desktop:install
if errorlevel 1 (
  echo ERRO: falha em "npm run desktop:install" ^(bun install^).
  goto :failed
)
echo.
echo Validando a instalacao com o typecheck do desktop...
call npm.cmd run desktop:typecheck
if errorlevel 1 (
  echo ERRO: typecheck do desktop falhou. Veja a mensagem acima.
  goto :failed
)
goto :deps_ok

:deps_ok
echo [1/4] Dependencias do monorepo: ok

REM ---------------------------------------------------------------
REM 2/4 Arquivo de ambiente do desktop
REM ---------------------------------------------------------------
if exist "apps\desktop\.env" goto :env_ok
echo [2/4] Criando apps\desktop\.env a partir do .env.example...
copy /y "apps\desktop\.env.example" "apps\desktop\.env" >nul
if errorlevel 1 (
  echo ERRO: nao foi possivel criar apps\desktop\.env.
  goto :failed
)
goto :env_done

:env_ok
echo [2/4] apps\desktop\.env: ja existe

:env_done
REM ---------------------------------------------------------------
REM 3/4 Bundle local do runtime
REM O "predev" do desktop recria sozinho quando estiver faltando ou
REM desatualizado; aqui so evitamos a surpresa na primeira execucao.
REM ---------------------------------------------------------------
if exist "apps\desktop\out\runtime-windows" goto :runtime_ok
echo.
echo [3/4] Preparando o bundle do runtime a partir do codigo local...
call npm.cmd run desktop:prepare-runtime:local
if errorlevel 1 (
  echo ERRO: falha em "npm run desktop:prepare-runtime:local".
  goto :failed
)
goto :runtime_done

:runtime_ok
echo [3/4] Bundle do runtime: ja preparado

:runtime_done
if /i "%MODE%"=="instalar" goto :setup_done
if /i "%MODE%"=="--install-only" goto :setup_done

REM ---------------------------------------------------------------
REM 4/4 App desktop (Electron + Vite). Ctrl+C encerra.
REM ---------------------------------------------------------------
echo.
echo [4/4] Iniciando o miraOS em modo de desenvolvimento...
echo       Pressione Ctrl+C nesta janela para encerrar.
echo.
call npm.cmd run desktop:dev
set "RUN_EXIT=%ERRORLEVEL%"

if not "%RUN_EXIT%"=="0" (
  echo.
  echo O app encerrou com codigo %RUN_EXIT%.
  goto :failed
)

echo.
echo O app encerrou sem reportar erros.
pause
exit /b 0

:setup_done
echo.
echo ============================================================
echo  Instalacao concluida. Rode este .bat sem argumentos para
echo  abrir o miraOS.
echo ============================================================
exit /b 0

:failed
echo.
echo A preparacao ou a inicializacao falhou. Veja a mensagem acima.
echo Se o erro for de compilacao nativa, confira Node.js 24, bun e as
echo Build Tools do Visual Studio ^(modulo C++^) instalados.
echo.
pause
exit /b 1
