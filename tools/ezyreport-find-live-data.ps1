# ---------------------------------------------------------------------------
# Nova Diagnostics - find where EzyReport keeps its LIVE data (read-only).
#
# Reads only the file-path settings from LABSETUP.MDB (on a temporary copy),
# then lists Access database files on every drive, newest first.
# Never reads patient data. Skips the password and email columns in LABSETUP.
#
# Run with EzyReport OPEN, so its lock file (.ldb) shows which database it uses:
#   & "C:\Windows\SysWOW64\WindowsPowerShell\v1.0\powershell.exe" -ExecutionPolicy Bypass -File "$env:USERPROFILE\Desktop\ezyreport-find-live-data.ps1"
# Output: Desktop\ezyreport-scan2.txt
# Compatible with Windows 7 / PowerShell 2.0.
# ---------------------------------------------------------------------------
param([string]$Root = "D:\PROGRAM FILES\EzyReport_PRO_New")

$ErrorActionPreference = "Continue"
$desktop = [Environment]::GetFolderPath("Desktop")
$outFile = Join-Path $desktop "ezyreport-scan2.txt"
$lines = New-Object System.Collections.ArrayList
function Out-Line([string]$s) { [void]$lines.Add($s) }

Out-Line ("EzyReport live-data locator - " + (Get-Date -Format "yyyy-MM-dd HH:mm"))
Out-Line ""

# 1. Paths EzyReport is configured to use (path settings only)
Out-Line "== File paths EzyReport is set to use (from LABSETUP.MDB) =="
Write-Host "Reading EzyReport settings..."
$setup = Join-Path $Root "LABSETUP.MDB"
$tmp = Join-Path $env:TEMP ("ezysetup_" + [Guid]::NewGuid().ToString("N") + ".mdb")
try {
    Copy-Item -LiteralPath $setup -Destination $tmp -Force
    $conn = New-Object -ComObject ADODB.Connection
    $conn.Open("Provider=Microsoft.Jet.OLEDB.4.0;Data Source=" + $tmp + ";Mode=Read;")
    $cols = @("ptfile", "masterfile", "printfile", "unitfilename", "groupfilename", "profilefilename",
              "urgentfilename", "remotedbname", "branch", "ver", "machinename")
    $sql = "SELECT " + (($cols | ForEach-Object { "[" + $_ + "]" }) -join ", ") + " FROM [setup]"
    $rs = $conn.Execute($sql)
    if (-not $rs.EOF) {
        foreach ($c in $cols) { Out-Line ("  " + $c + " = " + $rs.Fields.Item($c).Value) }
    }
    $rs.Close()
    $conn.Close()
} catch {
    Out-Line ("  Could not read settings: " + $_.Exception.Message)
}
Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
Out-Line ""

# 2. Access database and lock files on the PC's own hard drives, newest first.
#    cmd's dir is far faster than Get-ChildItem on PowerShell 2.0; network and
#    CD drives are skipped (DriveType 3 = local disk).
Out-Line "== Access database files on this PC's hard drives, newest first (.ldb = open right now) =="
$found = @()
$drives = @(Get-WmiObject Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object { $_.DeviceID })
foreach ($d in $drives) {
    if (-not $d) { continue }
    Write-Host ("Searching " + $d + " ...")
    $paths = @(cmd /c "dir /s /b /a-d `"$d\*.mdb`" `"$d\*.accdb`" `"$d\*.ldb`" 2>nul")
    foreach ($p in $paths) {
        if (-not $p -or $p -match '\\Windows\\') { continue }
        $item = Get-Item -LiteralPath $p -ErrorAction SilentlyContinue
        if ($item) { $found += $item }
    }
}
$found | Sort-Object LastWriteTime -Descending | Select-Object -First 80 | ForEach-Object {
    Out-Line ("{0:yyyy-MM-dd HH:mm}   {1,10:N0} KB   {2}" -f $_.LastWriteTime, [math]::Ceiling($_.Length / 1KB), $_.FullName)
}
if ($found.Count -eq 0) { Out-Line "  (none found)" }

Out-Line ""
Out-Line "End of scan. Only file paths, sizes, dates and path settings are listed."
$lines | Set-Content -Path $outFile -Encoding UTF8
Write-Host ""
Write-Host "Done. Send this file:  $outFile"
