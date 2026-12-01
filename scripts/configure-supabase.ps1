$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$poolerPath = Join-Path $projectRoot "supabase\.temp\pooler-url"
$envPath = Join-Path $projectRoot ".env.local"

if (-not (Test-Path -LiteralPath $poolerPath)) {
  throw "Supabase link metadata was not found. Link the project before running this script."
}

$poolerUrl = (Get-Content -Raw -LiteralPath $poolerPath).Trim()
$uri = [Uri]$poolerUrl
if ($uri.Host -ne "aws-0-eu-west-1.pooler.supabase.com" -or $uri.UserInfo -ne "postgres.bofsfnsrqkgayeqagfjd") {
  throw "The saved Supabase link is not the verified Ajaleye Hotel project."
}

$securePassword = Read-Host "Enter the Ajaleye Hotel Supabase database password" -AsSecureString
$passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
try {
  $plainPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
  if ([string]::IsNullOrWhiteSpace($plainPassword)) {
    throw "A database password is required."
  }

  $encodedPassword = [Uri]::EscapeDataString($plainPassword)
  $databaseUrl = "postgresql://$($uri.UserInfo):$encodedPassword@$($uri.Host):$($uri.Port)$($uri.AbsolutePath)?sslmode=require"

  $lines = if (Test-Path -LiteralPath $envPath) {
    @(Get-Content -LiteralPath $envPath)
  } else {
    @()
  }

  $replacement = "DATABASE_URL=`"$databaseUrl`""
  $found = $false
  $updated = foreach ($line in $lines) {
    if ($line -match '^DATABASE_URL=') {
      $found = $true
      $replacement
    } else {
      $line
    }
  }
  if (-not $found) {
    $updated = @($updated) + $replacement
  }

  [IO.File]::WriteAllLines($envPath, [string[]]$updated, [Text.UTF8Encoding]::new($false))
  Write-Host "Ajaleye Hotel DATABASE_URL saved securely to .env.local."
} finally {
  if ($passwordPointer -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
  }
  $plainPassword = $null
  $encodedPassword = $null
  $databaseUrl = $null
}
