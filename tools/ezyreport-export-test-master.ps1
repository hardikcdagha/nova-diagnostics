# ---------------------------------------------------------------------------
# Nova Diagnostics - export EzyReport's TEST LIST to CSV (read-only).
#
# Reads only USERMASTER_OLD.mdb (the unlocked 2013 test master): tests,
# parameters, normal ranges, groups, profiles, prices, branches, containers
# and preset remarks. It holds no patients, results or bills, and the tables
# are named one by one below, so nothing else is read.
# Works on a temporary copy; the original file is never opened.
#
# Run:
#   & "C:\Windows\SysWOW64\WindowsPowerShell\v1.0\powershell.exe" -ExecutionPolicy Bypass -File "$env:USERPROFILE\Desktop\ezyreport-export-test-master.ps1"
# Output: Desktop\ezyreport-test-master\ (one CSV per table)
# Compatible with Windows 7 / PowerShell 2.0.
# ---------------------------------------------------------------------------
param([string]$Root = "D:\PROGRAM FILES\EzyReport_PRO_New")

$ErrorActionPreference = "Continue"
$source = Join-Path $Root "USERMASTER_OLD.mdb"
$desktop = [Environment]::GetFolderPath("Desktop")
$outDir = Join-Path $desktop "ezyreport-test-master"
$tables = @("testunitmaster", "testgroupmaster", "testprofilemaster", "testdata", "branch", "CONTAINERTYPES", "remarks")

if (-not (Test-Path $source)) {
    Write-Host "Not found: $source"
    exit 1
}
New-Item -ItemType Directory -Path $outDir -Force | Out-Null
$tmp = Join-Path $env:TEMP ("ezymaster_" + [Guid]::NewGuid().ToString("N") + ".mdb")
Copy-Item -LiteralPath $source -Destination $tmp -Force

$conn = New-Object -ComObject ADODB.Connection
$conn.Open("Provider=Microsoft.Jet.OLEDB.4.0;Data Source=" + $tmp + ";Mode=Read;")

foreach ($t in $tables) {
    Write-Host ("Exporting " + $t + " ...")
    try {
        $rs = $conn.Execute("SELECT * FROM [" + $t + "]")
        $names = @()
        foreach ($f in $rs.Fields) { $names += $f.Name }
        $rows = New-Object System.Collections.ArrayList
        while (-not $rs.EOF) {
            $o = New-Object PSObject
            foreach ($n in $names) {
                $v = $rs.Fields.Item($n).Value
                if ($v -is [System.DBNull]) { $v = "" }
                $o | Add-Member -MemberType NoteProperty -Name $n -Value ([string]$v)
            }
            [void]$rows.Add($o)
            $rs.MoveNext()
        }
        $rs.Close()
        $file = Join-Path $outDir ($t + ".csv")
        if ($rows.Count -gt 0) {
            $rows | Export-Csv -Path $file -NoTypeInformation -Encoding UTF8
        } else {
            ('"' + ($names -join '","') + '"') | Set-Content -Path $file -Encoding UTF8
        }
        Write-Host ("  " + $rows.Count + " rows")
    } catch {
        Write-Host ("  Could not export " + $t + ": " + $_.Exception.Message)
    }
}

$conn.Close()
Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
Write-Host ""
Write-Host "Done. Send this folder:  $outDir"
