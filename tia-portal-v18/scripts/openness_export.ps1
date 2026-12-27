param(
    [Parameter(Mandatory = $true)][string]$ProjectPath,
    [Parameter(Mandatory = $true)][string]$OutDir,
    [switch]$NoBlocks,
    [switch]$NoHmi
)
# Read-only export helper for TIA Portal V18 using Openness (no project save).
# Exports: all PLC blocks (*.xml), all HMI screens (screen_XX_name.xml),
# all HMI tag tables (tags_table.xml), and prints a hardware/block summary.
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
function Safe-Name([string]$s) { return ($s -replace '[\\/:*?"<>| ]', '_') }

if (-not (Test-Path -LiteralPath $OutDir)) { New-Item -ItemType Directory -Path $OutDir | Out-Null }
$tia = $null; $proj = $null
try {
    $tia = New-Object 'Siemens.Engineering.TiaPortal' -ArgumentList ([Siemens.Engineering.TiaPortalMode]::WithoutUserInterface)
    $proj = $tia.Projects.Open((New-Object System.IO.FileInfo($ProjectPath)))
    Write-Output ("opened project: " + $proj.Name)

    $plc = $null; $hmi = $null
    foreach ($dev in @($proj.Devices)) {
        if ($null -eq $plc) { $plc = Find-Software $dev ([Siemens.Engineering.SW.PlcSoftware]) }
        if ($null -eq $hmi) { $hmi = Find-Software $dev ([Siemens.Engineering.Hmi.HmiTarget]) }
    }

    if ($null -ne $plc -and -not $NoBlocks) {
        # Compile first: exporting uncompiled blocks may fail with
        # "Inconsistent blocks and PLC data types (UDT) cannot be exported."
        $csvc = Get-ServiceObject $plc ([Siemens.Engineering.Compiler.ICompilable])
        if ($null -ne $csvc) {
            $cr = $csvc.Compile()
            Write-Output ("PLC compile state=" + $cr.State + " messages=" + @($cr.Messages).Count)
        }
        $i = 0
        foreach ($b in @($plc.BlockGroup.Blocks)) {
            $i++
            $f = Join-Path $OutDir ("{0:d2}_{1}.xml" -f $i, (Safe-Name $b.Name))
            try {
                if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f -Force }
                $b.Export((New-Object System.IO.FileInfo($f)), [Siemens.Engineering.ExportOptions]::WithDefaults)
                Write-Output ("  block [{0}] {1} -> {2}" -f $b.GetType().Name, $b.Name, (Split-Path -Leaf $f))
            } catch { Write-Output ("  block export FAIL [" + $b.Name + "]: " + $_.Exception.Message) }
        }
    }

    if ($null -ne $hmi -and -not $NoHmi) {
        $i = 0
        foreach ($s in @($hmi.ScreenFolder.Screens)) {
            $i++
            $f = Join-Path $OutDir ("screen_{0:d2}_{1}.xml" -f $i, (Safe-Name $s.Name))
            try {
                if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f -Force }
                $s.Export((New-Object System.IO.FileInfo($f)), [Siemens.Engineering.ExportOptions]::WithDefaults)
                Write-Output ("  screen {0} -> {1}" -f $s.Name, (Split-Path -Leaf $f))
            } catch { Write-Output ("  screen export FAIL [" + $s.Name + "]: " + $_.Exception.Message) }
        }
        foreach ($t in @($hmi.TagFolder.TagTables)) {
            $f = Join-Path $OutDir ("tags_" + (Safe-Name $t.Name) + ".xml")
            try {
                if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f -Force }
                $t.Export((New-Object System.IO.FileInfo($f)), [Siemens.Engineering.ExportOptions]::WithDefaults)
                Write-Output ("  hmi tag table {0} ({1} tags) -> {2}" -f $t.Name, @($t.Tags).Count, (Split-Path -Leaf $f))
            } catch { Write-Output ("  hmi tag table export FAIL [" + $t.Name + "]: " + $_.Exception.Message) }
        }
    }
    Write-Output "[EXIT] 0"
    exit 0
} catch {
    Write-Output ("[FATAL] " + $_.Exception.Message)
    $ex = $_.Exception.InnerException
    while ($null -ne $ex) { Write-Output ("  " + $ex.GetType().Name + ": " + $ex.Message); $ex = $ex.InnerException }
    exit 1
} finally {
    if ($null -ne $proj) { try { $proj.Dispose() } catch {} }
    if ($null -ne $tia) { try { $tia.Dispose() } catch {} }
}
