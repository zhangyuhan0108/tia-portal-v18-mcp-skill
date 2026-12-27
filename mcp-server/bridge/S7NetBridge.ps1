<#
.SYNOPSIS
    Long-lived S7.Net bridge for PLC online data access (JSON lines over stdin/stdout).

.DESCRIPTION
    Place S7.Net.dll (from NuGet package S7.Net) in bridge/lib/ or set S7NET_DLL.
    The MCP server keeps this process alive so the TCP connection to the PLC persists.
    Only raw byte reads/writes happen here; S7 address parsing and endianness
    conversion are performed in TypeScript for both mock and real backends.
#>
param(
    [string]$DllPath = '.\lib\S7.Net.dll',
    [int]$Port = 102
)

$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$script:DllPath = $DllPath
$script:Port = $Port
$script:Plc = $null
$script:Endpoint = ''
$script:Loaded = $false

function Write-Log([string]$Message) {
    [Console]::Error.WriteLine("[s7net-bridge] $Message")
    [Console]::Error.Flush()
}

function Load-S7Net {
    if ($script:Loaded) { return }
    if (-not (Test-Path -LiteralPath $script:DllPath)) {
        throw "S7.Net.dll not found: $($script:DllPath). Download S7.Net from NuGet into bridge/lib/ or set S7NET_DLL."
    }
    [void][System.Reflection.Assembly]::LoadFrom((Resolve-Path -LiteralPath $script:DllPath).Path)
    $script:Loaded = $true
    Write-Log "Loaded $($script:DllPath)"
}

function Get-DataType([string]$Area) {
    switch ($Area.ToUpperInvariant()) {
        'I' { return [S7.Net.DataType]::Input }
        'Q' { return [S7.Net.DataType]::Output }
        'M' { return [S7.Net.DataType]::Memory }
        'DB' { return [S7.Net.DataType]::DataBlock }
        default { throw "Unsupported S7 area: $Area" }
    }
}

function Invoke-Command([string]$Cmd, $Params) {
    switch ($Cmd) {
        'status' {
            return @{
                dllAvailable = (Test-Path -LiteralPath $script:DllPath)
                connected = ($null -ne $script:Plc -and $script:Plc.IsConnected)
                endpoint = $script:Endpoint
            }
        }
        'connect' {
            Load-S7Net
            if ($null -ne $script:Plc) {
                try { $script:Plc.Close() } catch {}
            }
            $cpuName = if ($Params.cpuType) { [string]$Params.cpuType } else { 'S71500' }
            try {
                $cpu = [Enum]::Parse([S7.Net.CpuType], $cpuName, $true)
            } catch {
                $cpu = [S7.Net.CpuType]::S71500
            }
            $ip = [string]$Params.ip
            $rack = [int]$Params.rack
            $slot = [int]$Params.slot
            $port = if ($Params.port) { [int]$Params.port } else { $script:Port }
            $script:Plc = New-Object -TypeName 'S7.Net.Plc' -ArgumentList $cpu, $ip, $port, $rack, $slot
            $script:Plc.Open()
            $script:Endpoint = "${ip}:${port} (rack $rack/slot $slot, $cpuName)"
            Write-Log "Connected to $($script:Endpoint)"
            return @{ connected = $true; endpoint = $script:Endpoint }
        }
        'disconnect' {
            if ($null -ne $script:Plc) {
                try { $script:Plc.Close() } catch {}
                $script:Plc = $null
            }
            $script:Endpoint = ''
            return @{ connected = $false }
        }
        'read_bytes' {
            if ($null -eq $script:Plc -or -not $script:Plc.IsConnected) { throw 'S7 is not connected' }
            $dt = Get-DataType ([string]$Params.area)
            $db = [int]$Params.dbNumber
            $offset = [int]$Params.offset
            $length = [int]$Params.length
            if ($length -lt 0 -or $length -gt 4096) { throw 'length must be in [0, 4096]' }
            $data = $script:Plc.ReadBytes($dt, $db, $offset, $length)
            return @{ bytes = @($data | ForEach-Object { [int]$_ }) }
        }
        'write_bytes' {
            if ($null -eq $script:Plc -or -not $script:Plc.IsConnected) { throw 'S7 is not connected' }
            $dt = Get-DataType ([string]$Params.area)
            $db = [int]$Params.dbNumber
            $offset = [int]$Params.offset
            $payload = [byte[]]@($Params.bytes | ForEach-Object { [byte]$_ })
            $script:Plc.WriteBytes($dt, $db, $offset, $payload)
            return @{ written = $payload.Length }
        }
        default { throw "Unknown command: $Cmd" }
    }
}

Write-Log 'Bridge ready (S7.Net)'
while ($null -ne ($line = [Console]::In.ReadLine())) {
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    $request = $null
    $id = $null
    try {
        $request = $line | ConvertFrom-Json
        $id = $request.id
        $params = if ($null -ne $request.params) { $request.params } else { [pscustomobject]@{} }
        $data = Invoke-Command ([string]$request.cmd) $params
        $response = [ordered]@{ id = $id; ok = $true; data = $data }
    } catch {
        Write-Log "Error: $($_.Exception.Message)"
        $response = [ordered]@{ id = $id; ok = $false; error = $_.Exception.Message }
    }
    [Console]::Out.WriteLine(($response | ConvertTo-Json -Depth 24 -Compress))
    [Console]::Out.Flush()
}
