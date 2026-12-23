<#
Стан сайту (рішення власника 2026-12-22): prefest (передстарт) або festive (той самий сайт плюс живі функції).
Подробиці й команди без обгортки — site-state.md поруч.

Запуск з PowerShell:
  cd D:\Work\Pets\Time2Fest\web
  powershell -ExecutionPolicy Bypass -File .\infra\cloudflare\site-state.ps1 -Env rehearsal -State get
  powershell -ExecutionPolicy Bypass -File .\infra\cloudflare\site-state.ps1 -Env production -State festive
  powershell -ExecutionPolicy Bypass -File .\infra\cloudflare\site-state.ps1 -Env production -State prefest

Що робить: wrangler kv key get|put state --binding SITE_STATE --env <Env> --remote (з теки workers/edge).
Нової версії Worker-а не створює: ні deploy, ні versions deploy, ні secret put.
Ключ API — лише зі змінної середовища CLOUDFLARE_API_TOKEN (скрипт його не читає з файлів і не друкує).
CLOUDFLARE_ACCOUNT_ID — не секрет, ставиться тут. Для production перед записом питає «так» (-Yes — без питання).
#>
param(
  [Parameter(Mandatory = $true)][ValidateSet('rehearsal', 'production')][string]$Env,
  [Parameter(Mandatory = $true)][ValidateSet('prefest', 'festive', 'get')][string]$State,
  [switch]$Yes
)
$ErrorActionPreference = 'Stop'

if (-not $env:CLOUDFLARE_API_TOKEN) { Write-Host 'Немає змінної CLOUDFLARE_API_TOKEN (ключ з правом Workers KV Storage: Edit).'; exit 1 }
$env:CLOUDFLARE_ACCOUNT_ID = 'e39d1720eb4bf4e31999f4fa85b45fe9'

$Web = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$Edge = Join-Path $Web 'workers\edge'
$Wrangler = Join-Path $Web 'node_modules\wrangler\bin\wrangler.js'
if (-not (Test-Path $Wrangler)) { Write-Host "Немає wrangler: $Wrangler (pnpm install у web/)"; exit 1 }

# Ідентифікатор простору KV має бути вписаний у wrangler.json (kv_namespaces, binding SITE_STATE).
$Config = Get-Content -LiteralPath (Join-Path $Edge 'wrangler.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$Kv = @($Config.env.$Env.kv_namespaces | Where-Object { $_.binding -eq 'SITE_STATE' })
if ($Kv.Count -ne 1 -or -not $Kv[0].id -or $Kv[0].id -like 'REPLACE_WITH*') {
  Write-Host "У workers/edge/wrangler.json для env.$Env немає справжнього id простору KV SITE_STATE."; exit 1
}

function Get-State {
  $out = & node $Wrangler kv key get state --binding SITE_STATE --env $Env --remote --text
  if ($LASTEXITCODE -ne 0) { return $null }
  $line = $out | Where-Object { "$_".Trim() -match '^(prefest|festive)$' } | Select-Object -Last 1
  if ($line) { return "$line".Trim() }
  return $null
}

Push-Location $Edge
try {
  $before = Get-State
  if (-not $before) { $before = '(ключа немає — Worker вважає prefest)' }
  Write-Host "env.$Env — зараз у KV: $before"
  if ($State -eq 'get') { exit 0 }

  if ($Env -eq 'production' -and -not $Yes) {
    $answer = Read-Host "Перемкнути time2fest.com на $State? Напиши «так»"
    if ($answer -ne 'так') { Write-Host 'Скасовано, нічого не змінено.'; exit 0 }
  }
  & node $Wrangler kv key put state $State --binding SITE_STATE --env $Env --remote
  if ($LASTEXITCODE -ne 0) { Write-Host "kv key put завершився з кодом $LASTEXITCODE"; exit $LASTEXITCODE }
  $after = Get-State
  Write-Host "env.$Env — тепер у KV: $after"
  Write-Host 'Нові сторінки — протягом ~1–2 хв (KV до 60 с + пам''ять ізоляту 10 с); відкриті вкладки — ще до 60 с опитування + 0–120 с випадкової затримки.'
  if ($after -ne $State) { exit 1 }
  exit 0
} finally {
  Pop-Location
}
