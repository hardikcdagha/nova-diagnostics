# ---------------------------------------------------------------------------
# Nova Diagnostics - EzyReport database STRUCTURE scan (read-only)
#
# What it does:
#   - Lists EzyReport's database files (names, sizes, dates).
#   - For each database, lists table names, column names/types and row counts.
#   - Works on COPIES in a temp folder, so EzyReport's live files are never
#     opened or changed. The copies are deleted at the end.
#
# What it does NOT do:
#   - It never reads or writes any patient name, number, result or amount.
#     Only structure (table and column names) and counts go into the report.
#
# How to run (on the lab PC, ideally with EzyReport closed):
#   1. Copy this file to the Desktop.
#   2. Press Start, type cmd, open it, and paste this ONE line:
#      C:\Windows\SysWOW64\WindowsPowerShell\v1.0\powershell.exe -ExecutionPolicy Bypass -File "%USERPROFILE%\Desktop\ezyreport-structure-scan.ps1"
#      (The 32-bit PowerShell is needed because the old database drivers are 32-bit.)
#   3. A file "ezyreport-structure.txt" appears on the Desktop. Send that file.
#
# Compatible with Windows 7 / PowerShell 2.0.
# ---------------------------------------------------------------------------
param([string]$Root = "D:\PROGRAM FILES\EzyReport_PRO_New")

$ErrorActionPreference = "Continue"
$desktop = [Environment]::GetFolderPath("Desktop")
$outFile = Join-Path $desktop "ezyreport-structure.txt"
$work = Join-Path $env:TEMP ("ezyscan_" + [Guid]::NewGuid().ToString("N"))
$lines = New-Object System.Collections.ArrayList
function Out-Line([string]$s) { [void]$lines.Add($s) }

# ADO data type codes -> readable names (no data is read, only the type of each column)
$types = @{ 2="smallint"; 3="integer"; 4="single"; 5="double"; 6="currency"; 7="date"; 11="yes/no";
            17="byte"; 72="guid"; 128="binary"; 129="text"; 130="text"; 131="decimal"; 133="date";
            135="datetime"; 200="text"; 201="memo"; 202="text"; 203="memo"; 204="binary"; 205="ole/binary" }

Out-Line ("EzyReport structure scan - " + (Get-Date -Format "yyyy-MM-dd HH:mm"))
Out-Line ("Folder scanned: " + $Root)
Out-Line ""

if (-not (Test-Path $Root)) {
    Out-Line "Folder not found. Edit the path at the top of the script and run again."
    $lines | Set-Content -Path $outFile -Encoding UTF8
    Write-Host "Folder not found: $Root"
    exit 1
}

# 1. Inventory of data and config files (names only; contents are not read)
Out-Line "== Data, report-template (.rpt), help and program files =="
$patterns = @("*.mdb","*.accdb","*.mde","*.dbf","*.fpt","*.dbt","*.cdx","*.mdx","*.ndx","*.ntx","*.ldb","*.mdw","*.ini","*.cfg","*.udl","*.dsn","*.rpt","*.hlp","*.chm","*.exe")
$all = Get-ChildItem -Path $Root -Recurse -Include $patterns -ErrorAction SilentlyContinue | Where-Object { -not $_.PSIsContainer }
foreach ($f in $all) {
    $rel = $f.FullName.Substring($Root.Length)
    Out-Line ("{0}   {1:N0} KB   modified {2:yyyy-MM-dd}" -f $rel, [math]::Ceiling($f.Length / 1KB), $f.LastWriteTime)
}
if (-not $all) { Out-Line "(no database files found in this folder - the data may live on another drive)" }
Out-Line ""

New-Item -ItemType Directory -Path $work -Force | Out-Null

function Describe-Tables($conn, [string]$label, [string[]]$tableNames) {
    foreach ($t in $tableNames) {
        try {
            $rsCount = $conn.Execute("SELECT COUNT(*) FROM [" + $t + "]")
            $count = $rsCount.Fields.Item(0).Value
            $rsCount.Close()
        } catch { $count = "?" }
        Out-Line ("  TABLE " + $t + "   (" + $count + " rows)")
        try {
            # WHERE 1=0 returns column definitions with no rows, so no values are read.
            $rs = $conn.Execute("SELECT * FROM [" + $t + "] WHERE 1=0")
            foreach ($fld in $rs.Fields) {
                $tn = $types[[int]$fld.Type]; if (-not $tn) { $tn = "type " + $fld.Type }
                Out-Line ("      - " + $fld.Name + " : " + $tn)
            }
            $rs.Close()
        } catch { Out-Line ("      (could not list columns: " + $_.Exception.Message + ")") }
    }
}

# 2. Access databases (.mdb / .accdb / .mde)
$access = @($all | Where-Object { @(".mdb",".accdb",".mde") -contains $_.Extension.ToLower() })
# PowerShell 2.0 runs a foreach once over $null, so skip empty entries.
foreach ($db in $access) {
    if (-not $db) { continue }
    $rel = $db.FullName.Substring($Root.Length)
    Out-Line ("== Access database: " + $rel + " ==")
    $copy = Join-Path $work ([Guid]::NewGuid().ToString("N") + $db.Extension)
    try {
        Copy-Item -LiteralPath $db.FullName -Destination $copy -Force
        $conn = New-Object -ComObject ADODB.Connection
        $provider = "Microsoft.Jet.OLEDB.4.0"
        if ($db.Extension.ToLower() -eq ".accdb") { $provider = "Microsoft.ACE.OLEDB.12.0" }
        $conn.Open("Provider=" + $provider + ";Data Source=" + $copy + ";Mode=Read;")
        $schema = $conn.OpenSchema(20)   # 20 = list of tables
        $names = @()
        while (-not $schema.EOF) {
            if ($schema.Fields.Item("TABLE_TYPE").Value -eq "TABLE") { $names += $schema.Fields.Item("TABLE_NAME").Value }
            $schema.MoveNext()
        }
        $schema.Close()
        Describe-Tables $conn $rel $names
        $conn.Close()
    } catch {
        Out-Line ("  Could not open: " + $_.Exception.Message)
        Out-Line "  (If it mentions a password, the database is protected - note that and send the file anyway.)"
    }
    Out-Line ""
}

# 3. dBase / FoxPro tables (.dbf), grouped by folder
$dbfDirs = @($all | Where-Object { $_.Extension.ToLower() -eq ".dbf" } | ForEach-Object { $_.DirectoryName } | Sort-Object -Unique)
foreach ($dir in $dbfDirs) {
    if (-not $dir) { continue }
    $rel = $dir.Substring($Root.Length); if (-not $rel) { $rel = "\" }
    Out-Line ("== dBase tables in: " + $rel + " ==")
    $copyDir = Join-Path $work ([Guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory -Path $copyDir -Force | Out-Null
    Get-ChildItem -Path $dir -ErrorAction SilentlyContinue |
        Where-Object { -not $_.PSIsContainer -and @(".dbf",".fpt",".dbt",".cdx",".mdx",".ndx") -contains $_.Extension.ToLower() } |
        ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $copyDir -Force }
    $names = Get-ChildItem -Path $copyDir -Filter *.dbf | ForEach-Object { $_.BaseName }
    try {
        $conn = New-Object -ComObject ADODB.Connection
        $conn.Open("Provider=Microsoft.Jet.OLEDB.4.0;Data Source=" + $copyDir + ";Extended Properties=dBASE IV;Mode=Read;")
        Describe-Tables $conn $rel $names
        $conn.Close()
    } catch {
        Out-Line ("  Could not open with the dBase driver: " + $_.Exception.Message)
        foreach ($n in $names) { Out-Line ("  TABLE " + $n + "   (file found, columns not read)") }
    }
    Out-Line ""
}

# 4. Clean up the temporary copies
Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue

Out-Line "End of scan. This file contains only file names, table names, column names and row counts."
$lines | Set-Content -Path $outFile -Encoding UTF8
Write-Host ""
Write-Host "Done. Send this file:  $outFile"
