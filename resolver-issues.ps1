[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [ValidateNotNullOrEmpty()]
    [int[]]$Issues,

    [string]$Agent = "tech-lead",
    [string]$Model = "opencode/subq-savant-1.4-free",
    [int]$MaxRetries = 4,
    [int]$BaseRetrySeconds = 20,
    [int]$PauseBetweenIssuesSeconds = 5,
    [switch]$ContinueOnError
)

$ErrorActionPreference = "Stop"

# Forzar UTF-8 para evitar mojibake en consola, logs y argumentos
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$utf8WithBom = New-Object System.Text.UTF8Encoding($true)

# Resolver ruta absoluta del directorio de logs para que los reintentos nunca fallen por CWD
$LogDir = Join-Path -Path (Get-Location).Path -ChildPath ".opencode-batch-logs"
if (-not (Test-Path -Path $LogDir)) {
    New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
}
$LogDir = (Resolve-Path -Path $LogDir).Path

function Write-LogLine {
    param(
        [string]$Path,
        [string]$Text,
        [System.Text.Encoding]$Encoding
    )

    $parent = Split-Path -Path $Path -Parent
    if ($parent -and -not (Test-Path -Path $parent)) {
        New-Item -ItemType Directory -Path $parent -Force | Out-Null
    }

    [System.IO.File]::AppendAllText($Path, $Text, $Encoding)
}

$failedIssues = New-Object System.Collections.Generic.List[int]

for ($i = 0; $i -lt $Issues.Count; $i++) {
    $issue = $Issues[$i]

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

    $attempt = 0
    $succeeded = $false

    while (-not $succeeded) {
        $attempt++

        if ($attempt -gt 1) {
            Write-LogLine -Path $logFile -Text "--- Reintento $($attempt - 1)/$MaxRetries para issue #$issue ---`r`n" -Encoding $utf8WithBom
        }

        $prevErrorAction = $ErrorActionPreference
        $ErrorActionPreference = "Continue"

        $outputLines = New-Object System.Collections.Generic.List[string]

        & opencode @opencodeArgs 2>&1 | ForEach-Object {
            $line = $_.ToString()
            $outputLines.Add($line)
            Write-LogLine -Path $logFile -Text ($line + "`r`n") -Encoding $utf8WithBom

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

        if (-not $quotaError -and $exitCode -eq 0) {
            $succeeded = $true
            Write-Host "Finalizada la ejecución de la issue #$issue." -ForegroundColor Green
            Write-Host ""
            break
        }

        if ($quotaError -and $attempt -le $MaxRetries) {
            $sleepSec = [Math]::Min(300, $BaseRetrySeconds * [Math]::Pow(2, $attempt - 1))
            Write-Warning "Cuota/límite transitorio en issue #$issue (reintento $attempt/$MaxRetries). Esperando ${sleepSec}s..."
            Start-Sleep -Seconds $sleepSec
            continue
        }

        Write-Host ""
        Write-Host "==========================================" -ForegroundColor Red
        if ($quotaError) {
            Write-Host "ERROR DE CUOTA / LÍMITE en la issue #$issue (tras $attempt intentos)" -ForegroundColor Red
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

        $failedIssues.Add($issue)

        if (-not $ContinueOnError) {
            exit 1
        }
        break
    }

    if ($PauseBetweenIssuesSeconds -gt 0 -and $i -lt ($Issues.Count - 1)) {
        Write-Host "Pausa de ${PauseBetweenIssuesSeconds}s antes de la siguiente issue..." -ForegroundColor DarkGray
        Start-Sleep -Seconds $PauseBetweenIssuesSeconds
    }
}

if ($failedIssues.Count -gt 0) {
    Write-Host "Lote finalizado con fallos en las issues: $($failedIssues -join ', ')" -ForegroundColor Yellow
    exit 1
}

Write-Host "Todas las issues de la lista han finalizado correctamente (sin push ni cierre)." -ForegroundColor Green