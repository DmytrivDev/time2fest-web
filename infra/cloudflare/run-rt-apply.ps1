<#
SPEC-22b, фаза P: rt.time2fest.com (realtime робочого середовища) через тунель t2f-production.

Запускає власник з PowerShell (оркестратор і сесії токена не читають):
  powershell -ExecutionPolicy Bypass -File D:\Work\Pets\Time2Fest\web\.claude\worktrees\spec-22b\infra\cloudflare\run-rt-apply.ps1

Що робить:
  1. cf.mjs plan --env production --allow-main-domain --with-access — показує зміни (очікувано рівно три:
     ingress тунелю t2f-production, CNAME rt.time2fest.com, правило t2f-realtime-production).
  2. Питає «так» і лише тоді — cf.mjs apply (з -PlanOnly — лише крок 1, без apply) з тими самими прапорцями.

Значень не друкує: токени читає сам cf.mjs (--secrets-file) і маскує їх у виводі; пошти власника й клієнт Google для Access — з owner.env,
у вивід іде лише їхня кількість. CLOUDFLARE_ACCOUNT_ID і CLOUDFLARE_ZONE_ID — не секрети.
#>
param([switch]$PlanOnly)
$ErrorActionPreference = 'Stop'

$SecretsFile = 'D:\Work\Pets\Time2Fest\dashboard\secrets\.env'
$OwnerEnv = Join-Path $PSScriptRoot '.local\owner.env'
if (-not (Test-Path $OwnerEnv)) { $OwnerEnv = 'D:\Work\Pets\Time2Fest\web\infra\cloudflare\.local\owner.env' }
$Web = Resolve-Path (Join-Path $PSScriptRoot '..\..')

foreach ($f in @($SecretsFile, $OwnerEnv)) {
  if (-not (Test-Path $f)) { Write-Host "Немає файлу: $f"; exit 1 }
}

$env:CLOUDFLARE_ACCOUNT_ID = 'e39d1720eb4bf4e31999f4fa85b45fe9'
$env:CLOUDFLARE_ZONE_ID = '06347d1502c0fdad39baa61582234a8a'

# owner.env (T2F_OWNER_EMAILS, CF_ACCESS_GOOGLE_CLIENT_ID) — у змінні процесу, без виводу.
foreach ($line in Get-Content -LiteralPath $OwnerEnv -Encoding UTF8) {
  if ($line -match '^\s*([A-Z0-9_]+)\s*=\s*(.*)$') {
    Set-Item -Path ("Env:" + $Matches[1]) -Value ($Matches[2].Trim().Trim('"').Trim("'"))
  }
}
if (-not $env:T2F_OWNER_EMAILS) { Write-Host "У $OwnerEnv немає T2F_OWNER_EMAILS"; exit 1 }

$Cf = Join-Path $Web 'infra\cloudflare\cf.mjs'
$Flags = @('--env', 'production', '--allow-main-domain', '--with-access', '--secrets-file', $SecretsFile)

Push-Location $Web
try {
  Write-Host '=== 1/2 plan ==='
  & node $Cf plan @Flags
  if ($LASTEXITCODE -ne 0) { Write-Host "plan завершився з кодом $LASTEXITCODE — apply не запускаю"; exit $LASTEXITCODE }

  if ($PlanOnly) { Write-Host '-PlanOnly: apply не запускаю.'; exit 0 }
  Write-Host ''
  Write-Host 'Очікувано рівно три зміни: ingress тунелю t2f-production, CNAME rt.time2fest.com, правило t2f-realtime-production.'
  $answer = Read-Host 'Застосувати? Напиши «так»'
  if ($answer -ne 'так') { Write-Host 'Скасовано, нічого не змінено.'; exit 0 }

  Write-Host '=== 2/2 apply ==='
  & node $Cf apply @Flags
  $code = $LASTEXITCODE
  Write-Host "apply: код $code"
  exit $code
} finally {
  Pop-Location
}
