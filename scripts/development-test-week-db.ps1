param(
  [Parameter(Mandatory=$true)][ValidateSet('start','create-db','drop-db','stop')] [string]$Action,
  [Parameter(Mandatory=$true)][ValidatePattern('^AJAL_TEST_WEEK_[A-Z0-9_-]+$')] [string]$RunId,
  [switch]$Execute,
  [string]$Confirm
)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$bin=Join-Path $root '.tmp\postgresql-16.15\pgsql\bin'
$data=Join-Path $root '.tmp\ajaleye_handover_disposable_pgdata'
$db=('ajaleye_test_week_'+($RunId.Substring('AJAL_TEST_WEEK_'.Length).ToLower() -replace '[^a-z0-9_]','_'))
$port='55440'
if(!(Test-Path (Join-Path $bin 'pg_ctl.exe'))){throw 'Workspace-local PostgreSQL is unavailable.'}
if($Action -eq 'start') { & (Join-Path $bin 'pg_ctl.exe') -D $data -l (Join-Path $root '.tmp\test-week-postgres.log') -o "-p $port -h 127.0.0.1" start; exit $LASTEXITCODE }
if($Action -eq 'stop') { & (Join-Path $bin 'pg_ctl.exe') -D $data stop; exit $LASTEXITCODE }
$env:PGHOST='127.0.0.1';$env:PGPORT=$port;$env:PGUSER='ajaleye_test_admin'
if($Action -eq 'create-db') {
  if(!$Execute){Write-Output "DRY RUN: would create isolated database $db";exit 0}
  $exists=& (Join-Path $bin 'psql.exe') -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname='$db'"
  if($exists){throw 'Refusing to reuse an existing database.'}
  & (Join-Path $bin 'createdb.exe') $db; exit $LASTEXITCODE
}
if($Action -eq 'drop-db') {
  if(!$Execute){Write-Output "DRY RUN: would dispose isolated database $db";exit 0}
  if($Confirm -ne $RunId){throw 'Exact -Confirm RunId is required.'}
  if($db -notmatch '^ajaleye_test_week_'){throw 'Unsafe database name.'}
  & (Join-Path $bin 'dropdb.exe') --if-exists $db; exit $LASTEXITCODE
}
