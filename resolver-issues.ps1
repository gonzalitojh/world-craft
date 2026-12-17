[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [ValidateNotNullOrEmpty()]
    [int[]]$Issues,

    [string]$Agent = "tech-lead",
    [string]$Model = "opencode/subq-savant-1.4-free"
)

$ErrorActionPreference = "Stop"

# Forzar UTF-8 para evitar mojibake (Ã³, Ã©, etc.) en consola, logs y argumentos
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

$LogDir = ".opencode-batch-logs"
if (-not (Test-Path -Path $LogDir)) {
    New-Item -ItemType Directory -Path $LogDir | Out-Null
}

foreach ($issue in $Issues) {
    $prompt = @"
Resuelve la issue #$issue siguiendo AGENTS.md.
Reglas obligatorias para esta ejecución automatizada:
- No me hagas preguntas ni esperes confirmación: si surge alguna duda técnica o ambigüedad durante la implementación, elige y aplica directamente la opción recomendada (la primera o más estándar según las convenciones del proyecto) y continúa.
- Realiza todos los cambios en local, pasa las validaciones/tests correspondientes y haz commit si procede según las reglas del proyecto.
- NO hagas git push bajo ningún concepto.
- NO cierres la issue en GitHub (déjala abierta).
"@

    $timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
    $logFile = Join-Path $LogDir "issue-$issue-$timestamp.log"

    Write-Host "==========================================" -ForegroundColor Cyan
    Write-Host "Iniciando nueva sesión para la issue #$issue" -ForegroundColor Cyan
    Write-Host "Log: $logFile" -ForegroundColor Cyan
    Write-Host "==========================================" -ForegroundColor Cyan

    $opencodeArgs = @("run")
    if (-not [string]::IsNullOrWhiteSpace($Agent)) {
        $opencodeArgs += @("--agent", $Agent)
    }
    if (-not [string]::IsNullOrWhiteSpace($Model)) {
        $opencodeArgs += @("--model", $Model)
    }
    $opencodeArgs += $prompt

    $prevErrorAction = $ErrorActionPreference
    $ErrorActionPreference = "Continue"

    $outputLines = New-Object System.Collections.Generic.List[string]

    & opencode @opencodeArgs 2>&1 | ForEach-Object {
        $line = $_.ToString()
        $outputLines.Add($line)
        $line | Out-File -FilePath $logFile -Append -Encoding utf8BOM

        if ($_ -is [System.Management.Automation.ErrorRecord]) {
            Write-Host $line -ForegroundColor Red
        }
        else {
            Write-Host $line
        }
    }

    $exitCode = $LASTEXITCODE
    $ErrorActionPreference = $prevErrorAction

    $fullOutput = $outputLines -join "`n"
    $quotaError = $fullOutput -match "(?i)(free limit exceeded|rate limit|quota exceeded|insufficient_quota|too many requests|\b429\b)"

    if ($quotaError -or $exitCode -ne 0) {
        Write-Host ""
        Write-Host "==========================================" -ForegroundColor Red
        if ($quotaError) {
            Write-Host "ERROR DE CUOTA / LÍMITE DETECTADO en la issue #$issue" -ForegroundColor Red
        }
        else {
            Write-Host "ERROR EN OPENCODE (código de salida: $exitCode) en la issue #$issue" -ForegroundColor Red
        }
        Write-Host "Detalle completo guardado en: $logFile" -ForegroundColor Yellow
        Write-Host "==========================================" -ForegroundColor Red

        $tail = $outputLines | Select-Object -Last 15
        if ($tail) {
            Write-Host "--- Últimas líneas de salida ---" -ForegroundColor Yellow
            $tail | ForEach-Object { Write-Host $_ -ForegroundColor Red }
        }

        exit 1
    }

    Write-Host "Finalizada la ejecución de la issue #$issue." -ForegroundColor Green
    Write-Host ""
}

Write-Host "Todas las issues de la lista han finalizado (sin push ni cierre)." -ForegroundColor Green