@echo off
setlocal

set "ROOT=%~dp0"
pushd "%ROOT%"

echo [mira-os] Instalando dependencias do desktop...
call npm run desktop:install
if errorlevel 1 goto :fail

if not exist "apps\desktop\.env" (
    if exist "apps\desktop\.env.example" (
        echo [mira-os] Criando apps\desktop\.env a partir de .env.example...
        copy "apps\desktop\.env.example" "apps\desktop\.env" >nul
    ) else (
        echo [mira-os] Aviso: apps\desktop\.env.example nao encontrado; crie apps\desktop\.env manualmente se necessario.
    )
) else (
    echo [mira-os] apps\desktop\.env ja existe; mantendo arquivo atual.
)

echo [mira-os] Preparando runtime local...
call npm run desktop:prepare-runtime:local
if errorlevel 1 goto :fail

echo.
echo [mira-os] Instalacao/preparacao concluida com sucesso.
echo Para iniciar, execute start-mira-os.bat
popd
exit /b 0

:fail
set "EXIT_CODE=%ERRORLEVEL%"
echo.
echo [mira-os] Falhou com codigo de erro %EXIT_CODE%.
popd
pause
exit /b %EXIT_CODE%
