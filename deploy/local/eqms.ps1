<#
.SYNOPSIS
  Run the whole EQMS stack on this Windows machine for testing (phase 11, slice 8). Synthetic data only.

.DESCRIPTION
  One script, one command per task. Run it from any folder in Windows PowerShell or PowerShell 7:

    .\deploy\local\eqms.ps1 start            build what is missing, start, seed every role, open the browser
    .\deploy\local\eqms.ps1 start -Build     rebuild the five images first (after pulling new code)
    .\deploy\local\eqms.ps1 seed             add the walkthrough accounts again (safe to repeat)
    .\deploy\local\eqms.ps1 accounts         list the accounts you can sign in as
    .\deploy\local\eqms.ps1 open             open https://eqms.localhost:8443 in the browser
    .\deploy\local\eqms.ps1 outbox           the last emails the app "sent" (they never leave this machine)
    .\deploy\local\eqms.ps1 link -To qa@demo.example.edu [-Open]   newest sign-in link for that address
    .\deploy\local\eqms.ps1 superadmin       create the local Super Admin; prints its authenticator key once
    .\deploy\local\eqms.ps1 code             the current 6-digit code for an authenticator key you paste
    .\deploy\local\eqms.ps1 status           containers and their health
    .\deploy\local\eqms.ps1 logs [-Service api]
    .\deploy\local\eqms.ps1 stop             stop the containers, keep the data
    .\deploy\local\eqms.ps1 reset            ERASE all local data (database, files, outbox) and start fresh

  Needs Docker Desktop (running). Nothing here reaches a cloud service: the AI is the offline demo provider and
  email goes to the outbox file. docs/LOCAL_TEST_GUIDE.md walks through every feature with these commands.
#>
param(
  [Parameter(Position = 0)]
  [ValidateSet('start', 'seed', 'accounts', 'open', 'outbox', 'link', 'superadmin', 'code', 'status', 'logs', 'stop', 'reset', 'help')]
  [string]$Command = 'help',
  [switch]$Build,
  [switch]$Open,
  [switch]$Force,
  [string]$To,
  [int]$Count = 10,
  [string]$Service = 'api',
  [string]$Email = 'superadmin@zircomium.localhost'
)

# Docker writes progress to stderr, which Windows PowerShell 5.1 turns into errors when output is redirected; every
# docker call checks its exit code instead, and failures throw.
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Vm = Join-Path $Root 'deploy\vm'
$EnvFile = Join-Path $Vm '.env'
$Url = 'https://eqms.localhost:8443'
# The local layout answers this computer only: Caddy's ports are bound to the loopback address (security review).
# deploy\vm\.env holds it too (Initialize-EnvFile) for plain `docker compose up`; the VM sets 0.0.0.0 in its .env.
$env:CADDY_BIND_ADDRESS = '127.0.0.1'

function Write-Step([string]$Text) { Write-Host "== $Text" -ForegroundColor Cyan }

function Invoke-Docker {
  # Runs docker with the arguments given and stops the script if it fails.
  & docker @args
  if ($LASTEXITCODE -ne 0) { throw "docker $($args -join ' ') failed (exit $LASTEXITCODE)" }
}

function Invoke-Compose {
  Push-Location $Vm
  try { Invoke-Docker compose @args } finally { Pop-Location }
}

function Test-Docker {
  & docker info --format '{{.ServerVersion}}' *> $null
  if ($LASTEXITCODE -ne 0) { throw 'Docker is not running. Start Docker Desktop, wait until it says "Engine running", then try again.' }
}

function New-Secret([int]$Bytes) {
  $buffer = New-Object byte[] $Bytes
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($buffer)
  $rng.Dispose()
  return [Convert]::ToBase64String($buffer)
}

function Initialize-EnvFile {
  # A local .env with fresh random secrets. Never printed; git ignores the file.
  if (Test-Path $EnvFile) {
    # An older local .env: add the loopback bind next to DEV_SIGN_IN, so plain `docker compose up` keeps it too.
    $text = [IO.File]::ReadAllText($EnvFile)
    if ($text -notmatch '(?m)^CADDY_BIND_ADDRESS=') {
      Write-Step 'adding CADDY_BIND_ADDRESS=127.0.0.1 to deploy\vm\.env (only this computer reaches the stack)'
      $text = $text -replace '(?m)^(DEV_SIGN_IN=.*)$', "`$1`nCADDY_BIND_ADDRESS=127.0.0.1"
      if ($text -notmatch '(?m)^CADDY_BIND_ADDRESS=') { $text = $text.TrimEnd() + "`nCADDY_BIND_ADDRESS=127.0.0.1`n" }
      [IO.File]::WriteAllText($EnvFile, $text, (New-Object Text.UTF8Encoding $false))
    }
    return
  }
  Write-Step 'creating deploy\vm\.env for local use (random secrets, outbox email, demo AI)'
  $lines = Get-Content (Join-Path $Vm '.env.example')
  $local = @{
    'HTTP_PORT' = '8080'; 'HTTPS_PORT' = '8443'; 'PUBLIC_URL' = $Url; 'DEV_SIGN_IN' = 'true'
    'CADDY_BIND_ADDRESS' = '127.0.0.1'
    'NOTIFIER' = 'outbox'; 'LLM_PROVIDER' = 'demo'; 'REAL_DATA_ALLOWED' = 'false'
  }
  $secrets = 'PROXY_SECRET', 'POSTGRES_PASSWORD', 'EQMS_OWNER_PASSWORD', 'EQMS_APP_PASSWORD', 'EQMS_WORKER_PASSWORD', 'EQMS_AUTH_PASSWORD'
  $out = foreach ($line in $lines) {
    $name = ($line -split '=', 2)[0]
    if ($line -match '^[A-Z_]+=') {
      if ($local.ContainsKey($name)) { "$name=$($local[$name])" }
      elseif ($secrets -contains $name) { "$name=$(New-Secret 36)" }
      elseif ($name -eq 'SECRET_ENCRYPTION_KEY') { "$name=$(New-Secret 32)" }
      else { $line }
    } else { $line }
  }
  [IO.File]::WriteAllText($EnvFile, (($out -join "`n") + "`n"), (New-Object Text.UTF8Encoding $false))
}

function Test-Image([string]$Name) {
  & docker image inspect $Name *> $null
  return $LASTEXITCODE -eq 0
}

function Build-Images([bool]$Always) {
  $images = @(
    @{ Name = 'eqms-api:local'; Args = @('--target', 'runtime', (Join-Path $Root 'api')) },
    @{ Name = 'eqms-worker:local'; Args = @('--target', 'runtime', (Join-Path $Root 'worker')) },
    @{ Name = 'eqms-web:local'; Args = @((Join-Path $Root 'frontend')) },
    @{ Name = 'eqms-caddy:local'; Args = @('--pull', (Join-Path $Root 'deploy/vm/images/caddy')) },
    @{ Name = 'eqms-db:local'; Args = @('--pull', (Join-Path $Root 'deploy/vm/images/db')) }
  )
  foreach ($image in $images) {
    if ($Always -or -not (Test-Image $image.Name)) {
      Write-Step "building $($image.Name) (the first build takes several minutes)"
      Invoke-Docker build -t $image.Name @($image.Args)
    }
  }
}

function Wait-Healthy {
  Write-Step 'waiting for the stack to be healthy'
  Push-Location $Vm
  try {
    for ($i = 0; $i -lt 90; $i++) {
      $states = & docker compose ps --format '{{.Service}} {{.Status}}' 2>$null
      # caddy and the worker have no health check: running is enough. The others must report healthy.
      $ready = @($states | Where-Object { $_ -match '^(api|web|db) .*\(healthy\)' -or $_ -match '^(caddy|worker) Up' })
      if ($ready.Count -eq 5) { return }
      Start-Sleep -Seconds 2
    }
  } finally { Pop-Location }
  throw 'The stack did not become healthy in 3 minutes. Run: .\deploy\local\eqms.ps1 status   and   .\deploy\local\eqms.ps1 logs -Service api'
}

function Invoke-Seed {
  Write-Step 'seeding one account per role in each demo university'
  Push-Location $Vm
  try {
    $json = & docker compose run --rm --no-deps migrate python -m app.cli seed-walkthrough
    if ($LASTEXITCODE -ne 0) { throw 'seed-walkthrough failed' }
  } finally { Pop-Location }
  $seed = ($json -join "`n") | ConvertFrom-Json
  foreach ($university in $seed.universities) {
    Write-Host ("  {0} ({1} plan)" -f $university.university, $university.plan)
  }
  Write-Host "  Survey link for the demo university: $($seed.surveyLink)"
}

function Show-Accounts {
  Write-Host ''
  Write-Host 'Sign in at the quick sign-in list on the sign-in page, or with these addresses:' -ForegroundColor Green
  $roles = 'admin (University Admin)', 'qa (QA Director)', 'dean (Dean, College of Computing)', 'coordinator (Programme Coordinator, BSCS)', 'faculty (Faculty, teaches CS101)', 'reviewer (External Reviewer, time-limited)'
  foreach ($slug in 'demo', 'demo-uk', 'demo-us', 'demo-uae', 'demo-ksa') {
    Write-Host "  $slug"
    foreach ($role in $roles) {
      $key = ($role -split ' ', 2)[0]
      Write-Host ("    {0,-36} {1}" -f "$key@$slug.example.edu", ($role -split ' ', 2)[1])
    }
  }
  Write-Host '  Super Admin console: .\deploy\local\eqms.ps1 superadmin, then sign in at /platform/sign-in'
}

function Read-Outbox {
  Push-Location $Vm
  try { $raw = & docker compose exec -T api sh -c 'cat /data/outbox/outbox.jsonl 2>/dev/null' } finally { Pop-Location }
  return @($raw | Where-Object { $_ } | ForEach-Object { $_ | ConvertFrom-Json })
}

function Get-TotpCode([string]$Key) {
  $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  $clean = ($Key.ToUpperInvariant() -replace '[^A-Z2-7]', '')
  $bits = ''
  foreach ($char in $clean.ToCharArray()) { $bits += [Convert]::ToString($alphabet.IndexOf($char), 2).PadLeft(5, '0') }
  $bytes = for ($i = 0; $i + 8 -le $bits.Length; $i += 8) { [Convert]::ToByte($bits.Substring($i, 8), 2) }
  $step = [long][Math]::Floor(([DateTimeOffset]::UtcNow.ToUnixTimeSeconds()) / 30)
  $counter = [BitConverter]::GetBytes($step)
  if ([BitConverter]::IsLittleEndian) { [Array]::Reverse($counter) }
  $hmac = New-Object Security.Cryptography.HMACSHA1 (, [byte[]]$bytes)
  $hash = $hmac.ComputeHash($counter)
  $offset = $hash[$hash.Length - 1] -band 0x0f
  $value = ((([int]$hash[$offset] -band 0x7f) -shl 24) -bor ([int]$hash[$offset + 1] -shl 16)) -bor (([int]$hash[$offset + 2] -shl 8) -bor [int]$hash[$offset + 3])
  return ($value % 1000000).ToString('000000')
}

switch ($Command) {
  'start' {
    Test-Docker
    Initialize-EnvFile
    Build-Images $Build.IsPresent
    Write-Step 'starting the containers (migrations and the demo seed run first)'
    Invoke-Compose up -d --no-build
    Wait-Healthy
    Invoke-Seed
    Show-Accounts
    Write-Step "open $Url (the browser may warn once about the local certificate: continue to the site)"
    Start-Process $Url
  }
  'seed' { Test-Docker; Invoke-Seed; Show-Accounts }
  'accounts' { Show-Accounts }
  'open' { Start-Process $Url }
  'outbox' {
    Test-Docker
    $mails = Read-Outbox | Select-Object -Last $Count
    if (-not $mails) { Write-Host 'The outbox is empty.'; break }
    $mails | ForEach-Object {
      [pscustomobject]@{ Sent = $_.sent_at; To = $_.to; Kind = $_.kind; Subject = $_.subject }
    } | Format-Table -AutoSize -Wrap
    Write-Host 'Sign-in links: .\deploy\local\eqms.ps1 link -To <address> -Open   (a link signs that person in: keep it to yourself)'
  }
  'link' {
    Test-Docker
    if (-not $To) { throw 'Give the address: .\deploy\local\eqms.ps1 link -To qa@demo.example.edu' }
    $mail = Read-Outbox | Where-Object { $_.to -eq $To.ToLowerInvariant() -and $_.body -match '#token=' } | Select-Object -Last 1
    if (-not $mail) { throw "No sign-in link for $To yet. Ask for one on the sign-in page first." }
    $link = [regex]::Match($mail.body, 'https://\S+#token=[A-Za-z0-9_-]+').Value
    Write-Host "Newest link for $To (sent $($mail.sent_at), valid 15 minutes, works once):"
    if ($Open) { Start-Process $link } else { Write-Host $link }
  }
  'superadmin' {
    Test-Docker
    Write-Step "Super Admin $Email (local only). The authenticator key appears ONCE below: add it to an authenticator app, or keep this window and use: .\deploy\local\eqms.ps1 code"
    Push-Location $Vm
    try {
      & docker compose run --rm --no-deps migrate python -m app.cli add-platform-admin $Email 'Local Super Admin'
      if ($LASTEXITCODE -ne 0) {
        Write-Host 'Already exists: issuing a new authenticator key instead.'
        & docker compose run --rm --no-deps migrate python -m app.cli add-platform-admin $Email 'Local Super Admin' --reset-code
      }
    } finally { Pop-Location }
    Write-Host "Then open $Url/platform/sign-in, ask for a link with $Email, run: .\deploy\local\eqms.ps1 link -To $Email -Open"
  }
  'code' {
    $secure = Read-Host 'Paste the authenticator key (it is not shown or stored)' -AsSecureString
    $plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
    $left = 30 - ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() % 30)
    Write-Host "Code: $(Get-TotpCode $plain)   (valid for about $left more seconds)"
  }
  'status' { Test-Docker; Invoke-Compose ps }
  'logs' { Test-Docker; Invoke-Compose logs --tail 100 $Service }
  'stop' { Test-Docker; Invoke-Compose stop }
  'reset' {
    Test-Docker
    if (-not $Force) {
      $answer = Read-Host 'This ERASES the local database, uploaded files and the outbox. Type RESET to go on'
      if ($answer -ne 'RESET') { Write-Host 'Nothing changed.'; break }
    }
    Write-Step 'removing the containers and their data volumes'
    Invoke-Compose down -v
    & $PSCommandPath start
  }
  default { Get-Help $PSCommandPath -Detailed }
}
