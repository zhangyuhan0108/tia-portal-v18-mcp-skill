param(
    [Parameter(Mandatory = $true)][string]$ProjectPath,
    [string]$HmiTagsXml = '',
    [string[]]$ScreenXmls = @(),
    [switch]$DoCompile,
    [switch]$DoSave
)
# Import HMI tag table(s) and screen(s) into TIA Portal V18 using Openness.
# Fails loudly with inner exception chain; re-fetches HmiTarget after each failure
# (a failed Import can leave the previous HmiTarget handle unusable).
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$dll = 'D:\Program Files\Siemens\Automation\Portal V18\PublicAPI\V18\Siemens.Engineering.dll'
[void][System.Reflection.Assembly]::LoadFrom($dll)

function Get-ServiceObject($item, [Type]$svcType) {
    $m = $null
    try { $m = $item.GetType().GetMethods() | Where-Object { $_.Name -eq 'GetService' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 0 } | Select-Object -First 1 } catch {}
    if ($null -eq $m) { $m = [Siemens.Engineering.IEngineeringObject].GetMethods() | Where-Object { $_.Name -eq 'GetService' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 0 } | Select-Object -First 1 }
    try { return $m.MakeGenericMethod($svcType).Invoke($item, @()) } catch { return $null }
}
function Find-Software($item, [Type]$wantType) {
    $svc = Get-ServiceObject $item ([Siemens.Engineering.HW.Features.SoftwareContainer])
    if ($null -ne $svc) { $sw = $null; try { $sw = $svc.Software } catch {}; if ($null -ne $sw -and $sw -is $wantType) { return $sw } }
    try { foreach ($child in @($item.DeviceItems)) { $r = Find-Software $child $wantType; if ($null -ne $r) { return $r } } } catch {}
    return $null
}
function Get-Hmi($proj) {
    foreach ($dev in @($proj.Devices)) { $r = Find-Software $dev ([Siemens.Engineering.Hmi.HmiTarget]); if ($null -ne $r) { return $r } }
    return $null
}
function Dump-Ex($ex) {
    $lvl = 0
    while ($null -ne $ex -and $lvl -lt 8) { Write-Output (('  ' * ($lvl + 1)) + $ex.GetType().Name + ': ' + $ex.Message); $ex = $ex.InnerException; $lvl++ }
}

$tia = $null; $proj = $null; $exit = 0
try {
    $tia = New-Object 'Siemens.Engineering.TiaPortal' -ArgumentList ([Siemens.Engineering.TiaPortalMode]::WithoutUserInterface)
    $proj = $tia.Projects.Open((New-Object System.IO.FileInfo($ProjectPath)))
    Write-Output ("[1] project opened: " + $proj.Name)
    $hmi = Get-Hmi $proj
    if ($null -eq $hmi) { throw 'HMI target not found in project' }
    Write-Output ("[2] HMI target: " + $hmi.Name)

    if ($HmiTagsXml -and (Test-Path -LiteralPath $HmiTagsXml)) {
        try {
            $res = $hmi.TagFolder.TagTables.Import((New-Object System.IO.FileInfo($HmiTagsXml)), [Siemens.Engineering.ImportOptions]::Override)
            Write-Output ("[3] HMI tag table imported: " + ((@($res) | ForEach-Object { $_.Name }) -join ','))
        } catch {
            Write-Output "[3] HMI TAG IMPORT FAIL"
            Dump-Ex $_.Exception
            $exit = 2
        }
        $hmi = Get-Hmi $proj   # refresh handle even after failure
    }

    foreach ($sx in @($ScreenXmls)) {
        if (-not $sx) { continue }
        $leaf = Split-Path -Leaf $sx
        if (-not (Test-Path -LiteralPath $sx)) { Write-Output ("[4] SCREEN FILE MISSING: " + $leaf); $exit = 3; break }
        try {
            $res = $hmi.ScreenFolder.Screens.Import((New-Object System.IO.FileInfo($sx)), [Siemens.Engineering.ImportOptions]::Override)
            Write-Output ("[4] screen imported OK: " + $leaf + " -> " + ((@($res) | ForEach-Object { $_.Name }) -join ','))
        } catch {
            Write-Output ("[4] SCREEN IMPORT FAIL: " + $leaf)
            Dump-Ex $_.Exception
            $exit = 3
            $hmi = Get-Hmi $proj
            break
        }
        $hmi = Get-Hmi $proj
    }

    $hmi = Get-Hmi $proj
    foreach ($t in @($hmi.TagFolder.TagTables)) { Write-Output ("[5] tag table: " + $t.Name + " count=" + @($t.Tags).Count) }
    foreach ($s in @($hmi.ScreenFolder.Screens)) { Write-Output ("[5] screen: " + $s.Name) }

    if ($DoCompile) {
        $svc = Get-ServiceObject $hmi ([Siemens.Engineering.Compiler.ICompilable])
        if ($null -eq $svc) { throw 'ICompilable not found on HmiTarget' }
        Write-Output "[6] compiling HMI ..."
        $r = $svc.Compile()
        $err = 0; $warn = 0
        foreach ($m in @($r.Messages)) {
            $sev = ''; $txt = ''; $path = ''
            try { $sev = [string]$m.Severity } catch {}
            try { $txt = [string]$m.MessageText } catch { try { $txt = [string]$m.Message } catch {} }
            try { $path = [string]$m.Path } catch {}
            if ($sev -match 'Error') { $err++ } elseif ($sev -match 'Warning') { $warn++ }
            if ($sev -match 'Error|Warning') { Write-Output ("  [" + $sev + "] " + $path + " | " + $txt) }
        }
        Write-Output ("[6] HMI compile summary: errors=" + $err + " warnings=" + $warn + " total=" + @($r.Messages).Count + " state=" + $r.State)
        if ($err -gt 0) { $exit = 4 }
    }

    if ($DoSave) { $proj.Save(); Write-Output "[7] project saved" } else { Write-Output "[7] project NOT saved" }
} catch {
    Write-Output ("[FATAL] " + $_.Exception.Message)
    Dump-Ex $_.Exception
    if ($exit -eq 0) { $exit = 1 }
} finally {
    if ($null -ne $proj) { try { $proj.Dispose() } catch {} }
    if ($null -ne $tia) { try { $tia.Dispose() } catch {} }
}
Write-Output ("[EXIT] " + $exit)
exit $exit
