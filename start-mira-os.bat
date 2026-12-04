@echo off
setlocal

set "ROOT=%~dp0"
pushd "%ROOT%"

if not exist "node_modules" (
    echo [mira-os] Dependencias nao encontradas. Execute install-mira-os.bat primeiro.
    popd
    pause
    exit /b 1
)

echo [mira-os] Iniciando MiraOS/mira-os em modo desenvolvimento...
call npm run desktop:dev
set "EXIT_CODE=%ERRORLEVEL%"

if not "%EXIT_CODE%"=="0" (
    echo.
    echo [mira-os] Encerrado com codigo de erro %EXIT_CODE%.
    popd
    pause
    exit /b %EXIT_CODE%
)

popd
exit /b 0
