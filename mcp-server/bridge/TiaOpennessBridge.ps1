<#
.SYNOPSIS
    Long-lived TIA Portal V18 Openness bridge (JSON lines over stdin/stdout).

.DESCRIPTION
    The MCP server spawns this script once and keeps it alive so that the
    TiaPortal / Project COM handles remain valid across tool calls.
    All diagnostics go to stderr; stdout carries strictly one JSON response per request.

    Requires Windows PowerShell 5.1 and TIA Portal V18 with Openness option installed.
#>
param(
    [string]$DllPath = 'C:\Program Files\Siemens\Automation\Portal V18\PublicAPI\V18\Siemens.Engineering.dll',
    [string]$UiMode = 'WithoutUserInterface'
)

$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$script:Tia = $null
$script:UiMode = $UiMode
$script:DllPath = $DllPath
$script:Projects = @{}
$script:Loaded = $false

function Write-Log([string]$Message) {
    [Console]::Error.WriteLine("[openness-bridge] $Message")
    [Console]::Error.Flush()
}

function Load-Openness {
    if ($script:Loaded) { return }
    if (-not (Test-Path -LiteralPath $script:DllPath)) {
        throw "Openness assembly not found: $($script:DllPath). Install TIA Portal V18 with Openness or set TIA_OPENNESS_DLL."
    }
    $dllDir = Split-Path -Parent $script:DllPath
    [void][System.Reflection.Assembly]::LoadFrom($script:DllPath)
    $hmiDll = Join-Path $dllDir 'Siemens.Engineering.Hmi.dll'
    if (Test-Path -LiteralPath $hmiDll) {
        try {
            [void][System.Reflection.Assembly]::LoadFrom($hmiDll)
        } catch {
            Write-Log "Optional HMI assembly skipped: $($_.Exception.Message)"
        }
    }
    $script:Loaded = $true
    Write-Log "Loaded Openness assemblies from $dllDir"
}

function Get-Tia {
    if ($null -eq $script:Tia) {
        Load-Openness
        $mode = [Enum]::Parse([Siemens.Engineering.TiaPortalMode], $script:UiMode)
        $script:Tia = New-Object -TypeName 'Siemens.Engineering.TiaPortal' -ArgumentList $mode
        Write-Log "Started TIA Portal ($script:UiMode)"
    }
    return $script:Tia
}

function Find-Project {
    param([string]$Path)
    if ([string]::IsNullOrWhiteSpace($Path)) {
        foreach ($key in @($script:Projects.Keys)) { return $script:Projects[$key] }
        throw 'No project is open. Call open_project or create_project first.'
    }
    $resolved = [System.IO.Path]::GetFullPath($Path)
    if ($script:Projects.ContainsKey($resolved)) { return $script:Projects[$resolved] }
    foreach ($key in @($script:Projects.Keys)) {
        if ([string]::Equals($key, $resolved, [StringComparison]::OrdinalIgnoreCase)) {
            return $script:Projects[$key]
        }
    }
    throw "Project not open: $Path"
}

function Get-AttrSafe($Object, [string]$Name) {
    try {
        $value = $Object.GetAttribute($Name)
        if ($null -eq $value) { return $null }
        return [string]$value
    } catch { return $null }
}

function Get-PropSafe($Object, [string]$Name) {
    try {
        $prop = $Object.PSObject.Properties[$Name]
        if ($null -eq $prop) { return $null }
        $value = $prop.Value
        if ($null -eq $value) { return $null }
        return [string]$value
    } catch { return $null }
}

function Convert-DeviceNode($Node, [string]$NodePath) {
    $item = [ordered]@{
        name = [string](Get-PropSafe $Node 'Name')
        type = [string](Get-PropSafe $Node 'TypeIdentifier')
        typeIdentifier = Get-PropSafe $Node 'TypeIdentifier'
        orderNumber = Get-AttrSafe $Node 'OrderNumber'
        path = $NodePath
        children = @()
    }
    $children = @()
    $subItems = $null
    try { $subItems = @($Node.DeviceItems) } catch {}
    foreach ($sub in $subItems) {
        $subName = [string](Get-PropSafe $sub 'Name')
        $children += Convert-DeviceNode $sub "$NodePath/$subName"
    }
    $item['children'] = $children
    return [pscustomobject]$item
}

function Get-PlcSoftwareList($Project) {
    $result = @()
    foreach ($device in @($Project.Devices)) {
        $deviceName = [string](Get-PropSafe $device 'Name')
        $items = @()
        try { $items = @($device.DeviceItems) } catch {}
        foreach ($item in $items) {
            $sw = Find-SoftwareInItem $item $deviceName
            if ($null -ne $sw) { $result += $sw }
        }
    }
    return $result
}

function Invoke-ObjectGetService($Item, [Type]$ServiceType) {
    # Openness exposes generic GetService<T>(); PowerShell 5.1 cannot call generic
    # methods directly, so invoke it through reflection.
    $method = $null
    try {
        $method = $Item.GetType().GetMethods() | Where-Object {
            $_.Name -eq 'GetService' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 0
        } | Select-Object -First 1
    } catch {}
    if ($null -eq $method) {
        try {
            $iface = [Siemens.Engineering.IEngineeringObject]
            $method = $iface.GetMethods() | Where-Object {
                $_.Name -eq 'GetService' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 0
            } | Select-Object -First 1
        } catch {}
    }
    if ($null -eq $method) { return $null }
    try {
        $closed = $method.MakeGenericMethod($ServiceType)
        return $closed.Invoke($Item, @())
    } catch {
        Write-Log "GetService<$($ServiceType.Name)> failed: $($_.Exception.Message)"
        return $null
    }
}

function Find-SoftwareInItem($Item, [string]$DeviceName) {
    $found = @()
    try {
        $service = Invoke-ObjectGetService $Item ([Siemens.Engineering.HW.Features.SoftwareContainer])
        if ($null -ne $service) {
            $sw = $null
            try { $sw = $service.Software } catch { Write-Log "Software access failed: $($_.Exception.Message)" }
            if ($sw -is [Siemens.Engineering.SW.PlcSoftware]) {
                $found += [pscustomobject]@{
                    name = [string](Get-PropSafe $sw 'Name')
                    deviceName = $DeviceName
                    path = "$DeviceName/Software"
                    object = $sw
                }
            }
        }
    } catch { Write-Log "Find-SoftwareInItem failed: $($_.Exception.Message)" }
    if ($found.Count -gt 0) { return $found[0] }
    try {
        foreach ($child in @($Item.DeviceItems)) {
            $nested = Find-SoftwareInItem $child $DeviceName
            if ($null -ne $nested) { return $nested }
        }
    } catch {}
    return $null
}

function Get-PlcSoftwareByPath($Project, [string]$SoftwarePath) {
    $list = @(Get-PlcSoftwareList $Project)
    if ($list.Count -eq 0) { throw 'No PLC software found in project' }
    if ([string]::IsNullOrWhiteSpace($SoftwarePath)) { return $list[0] }
    foreach ($sw in $list) {
        if ($sw.name -eq $SoftwarePath -or $sw.path -eq $SoftwarePath -or $sw.path.EndsWith("/$SoftwarePath")) {
            return $sw
        }
    }
    throw "PLC software not found: $SoftwarePath"
}

function Convert-BlockInfo($Block, [string]$SwPath) {
    $name = [string](Get-PropSafe $Block 'Name')
    $number = $null
    $type = 'unknown'
    if ($name -match '^(OB|FB|FC|DB|UDT)(\d+)\s*\[') {
        $type = $Matches[1]
        $number = [int]$Matches[2]
    } else {
        $attrType = Get-AttrSafe $Block 'BlockType'
        if ($attrType) { $type = $attrType }
        $attrNum = Get-AttrSafe $Block 'Number'
        if ($attrNum) { try { $number = [int]$attrNum } catch {} }
    }
    $language = Get-PropSafe $Block 'ProgrammingLanguage'
    if (-not $language) { $language = Get-AttrSafe $Block 'ProgrammingLanguage' }
    return [pscustomobject]@{
        name = $name
        number = $number
        type = $type
        language = $language
        path = "$SwPath/Blocks/$name"
        plcSoftwarePath = $SwPath
        object = $Block
    }
}

function Get-BlockByPath($Project, [string]$BlockPath) {
    foreach ($sw in @(Get-PlcSoftwareList $Project)) {
        $blocks = @($sw.object.BlockGroup.Blocks)
        foreach ($block in $blocks) {
            $info = Convert-BlockInfo $block $sw.path
            if ($info.path -eq $BlockPath -or $info.name -eq $BlockPath -or $info.name -eq (Split-Path -Leaf $BlockPath)) {
                return $info
            }
        }
    }
    throw "Block not found: $BlockPath"
}

function Invoke-Command([string]$Cmd, $Params) {
    switch ($Cmd) {
        'status' {
            $projects = @()
            foreach ($key in @($script:Projects.Keys)) {
                $projects += [pscustomobject]@{ name = $script:Projects[$key].Name; path = $key }
            }
            return @{
                connected = ($null -ne $script:Tia)
                uiMode = $script:UiMode
                dllPath = $script:DllPath
                dllAvailable = (Test-Path -LiteralPath $script:DllPath)
                projects = $projects
            }
        }
        'connect' {
            if ($Params.uiMode) { $script:UiMode = [string]$Params.uiMode }
            [void](Get-Tia)
            return @{ connected = $true; uiMode = $script:UiMode }
        }
        'disconnect' {
            foreach ($key in @($script:Projects.Keys)) {
                try { $script:Projects[$key].Dispose() } catch {}
            }
            $script:Projects = @{}
            if ($null -ne $script:Tia) {
                try { $script:Tia.Dispose() } catch {}
                $script:Tia = $null
            }
            return @{ connected = $false }
        }
        'list_projects' {
            $tia = Get-Tia
            $list = @()
            foreach ($p in @($tia.Projects)) {
                $list += [pscustomobject]@{ name = [string](Get-PropSafe $p 'Name'); path = [string](Get-PropSafe $p 'Path') }
            }
            return @{ projects = $list }
        }
        'open_project' {
            $tia = Get-Tia
            $full = [System.IO.Path]::GetFullPath([string]$Params.path)
            $file = New-Object System.IO.FileInfo($full)
            if (-not $file.Exists) { throw "Project file not found: $full" }
            $project = if ($Params.upgrade) { $tia.Projects.OpenWithUpgrade($file) } else { $tia.Projects.Open($file) }
            $full = [System.IO.Path]::GetFullPath([string](Get-PropSafe $project 'Path'))
            $script:Projects[$full] = $project
            return @{ name = [string](Get-PropSafe $project 'Name'); path = $full; directory = $file.DirectoryName }
        }
        'create_project' {
            $tia = Get-Tia
            $dir = New-Object System.IO.DirectoryInfo([string]$Params.directory)
            $project = $tia.Projects.Create($dir, [string]$Params.name)
            $full = [System.IO.Path]::GetFullPath([string](Get-PropSafe $project 'Path'))
            $script:Projects[$full] = $project
            return @{ name = [string](Get-PropSafe $project 'Name'); path = $full; directory = $dir.FullName }
        }
        'save_project' {
            $p = Find-Project $Params.path
            $p.Save()
            return @{ saved = $true }
        }
        'close_project' {
            $p = Find-Project $Params.path
            $key = [System.IO.Path]::GetFullPath([string](Get-PropSafe $p 'Path'))
            $p.Close()
            $p.Dispose()
            $script:Projects.Remove($key)
            return @{ closed = $true }
        }
        'get_hardware_tree' {
            $p = Find-Project $Params.projectPath
            $nodes = @()
            foreach ($device in @($p.Devices)) {
                $name = [string](Get-PropSafe $device 'Name')
                $nodes += Convert-DeviceNode $device "$([string](Get-PropSafe $p 'Name'))/$name"
            }
            return @{ devices = $nodes }
        }
        'list_plc_software' {
            $p = Find-Project $Params.projectPath
            $list = @(Get-PlcSoftwareList $p) | ForEach-Object {
                [pscustomobject]@{ name = $_.name; deviceName = $_.deviceName; path = $_.path }
            }
            return @{ plcSoftware = $list }
        }
        'list_blocks' {
            $p = Find-Project $Params.projectPath
            $sw = Get-PlcSoftwareByPath $p $Params.plcSoftwarePath
            $list = @($sw.object.BlockGroup.Blocks) | ForEach-Object {
                $info = Convert-BlockInfo $_ $sw.path
                [pscustomobject]@{ name = $info.name; number = $info.number; type = $info.type; language = $info.language; path = $info.path; plcSoftwarePath = $sw.path }
            }
            return @{ blocks = $list }
        }
        'get_block_source' {
            $p = Find-Project $Params.projectPath
            $block = Get-BlockByPath $p ([string]$Params.blockPath)
            $tmp = [System.IO.Path]::Combine([System.IO.Path]::GetTempPath(), "tia_block_$([guid]::NewGuid().ToString('N')).xml")
            try {
                $exportOptions = [Enum]::Parse([Siemens.Engineering.ExportOptions], 'None')
                $block.object.Export((New-Object System.IO.FileInfo($tmp)), $exportOptions)
                $content = [System.IO.File]::ReadAllText($tmp, [System.Text.Encoding]::UTF8)
                return @{ path = $block.path; format = 'xml'; content = $content }
            } finally {
                if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
            }
        }
        'import_block' {
            $p = Find-Project $Params.projectPath
            $sw = Get-PlcSoftwareByPath $p $Params.plcSoftwarePath
            $tmp = [System.IO.Path]::Combine([System.IO.Path]::GetTempPath(), "tia_import_$([guid]::NewGuid().ToString('N')).xml")
            [System.IO.File]::WriteAllText($tmp, [string]$Params.xmlContent, [System.Text.UTF8Encoding]::new($false))
            try {
                $mode = if ($Params.options -eq 'none') { 'None' } else { 'Override' }
                $importOptions = [Enum]::Parse([Siemens.Engineering.ImportOptions], $mode)
                $imported = $sw.object.BlockGroup.Import((New-Object System.IO.FileInfo($tmp)), $importOptions)
                $nameMatch = [regex]::Match([string]$Params.xmlContent, '<SW\.Blocks\.[^>]*\s+Name="([^"]+)"')
                $actual = if ($null -ne $imported) { $imported } else {
                    if ($nameMatch.Success) {
                        @($sw.object.BlockGroup.Blocks) | Where-Object { (Get-PropSafe $_ 'Name') -eq $nameMatch.Groups[1].Value } | Select-Object -First 1
                    } else { $null }
                }
                if ($null -eq $actual) { throw 'Import completed but no block object was returned' }
                $info = Convert-BlockInfo $actual $sw.path
                return @{ name = $info.name; number = $info.number; type = $info.type; language = $info.language; path = $info.path; plcSoftwarePath = $sw.path }
            } finally {
                if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
            }
        }
        'list_tag_tables' {
            $p = Find-Project $Params.projectPath
            $sw = Get-PlcSoftwareByPath $p $Params.plcSoftwarePath
            $list = @($sw.object.TagTableGroup.TagTables) | ForEach-Object {
                [pscustomobject]@{
                    name = [string](Get-PropSafe $_ 'Name')
                    path = "$($sw.path)/Tags/$([string](Get-PropSafe $_ 'Name'))"
                    tagCount = @($_.Tags).Count
                }
            }
            return @{ tagTables = $list }
        }
        'list_tags' {
            $p = Find-Project $Params.projectPath
            $sw = Get-PlcSoftwareByPath $p $Params.plcSoftwarePath
            $tables = @($sw.object.TagTableGroup.TagTables)
            if ($Params.tagTableName) {
                $tables = @($tables | Where-Object { (Get-PropSafe $_ 'Name') -eq [string]$Params.tagTableName })
                if ($tables.Count -eq 0) { throw "Tag table not found: $($Params.tagTableName)" }
            }
            $list = @()
            foreach ($table in $tables) {
                $tName = [string](Get-PropSafe $table 'Name')
                foreach ($tag in @($table.Tags)) {
                    $list += [pscustomobject]@{
                        name = [string](Get-PropSafe $tag 'Name')
                        dataType = if (Get-PropSafe $tag 'DataTypeName') { [string](Get-PropSafe $tag 'DataTypeName') } else { Get-AttrSafe $tag 'DataTypeName' }
                        address = [string](Get-PropSafe $tag 'Address')
                        comment = [string](Get-PropSafe $tag 'Comment')
                        path = "$($sw.path)/Tags/$tName/$([string](Get-PropSafe $tag 'Name'))"
                        tagTable = $tName
                    }
                }
            }
            return @{ tags = $list }
        }
        'create_tag' {
            $p = Find-Project $Params.projectPath
            $sw = Get-PlcSoftwareByPath $p $Params.plcSoftwarePath
            $table = @($sw.object.TagTableGroup.TagTables) | Where-Object { (Get-PropSafe $_ 'Name') -eq [string]$Params.tagTableName } | Select-Object -First 1
            if ($null -eq $table) { throw "Tag table not found: $($Params.tagTableName)" }
            $dataType = [string]$Params.dataType
            $address = [string]$Params.address
            $tag = $table.Tags.Create([string]$Params.name, $dataType, $address)
            if ($Params.comment) { $tag.Comment = [string]$Params.comment }
            return @{
                name = [string](Get-PropSafe $tag 'Name')
                dataType = $dataType
                address = [string](Get-PropSafe $tag 'Address')
                comment = [string](Get-PropSafe $tag 'Comment')
                path = "$($sw.path)/Tags/$($Params.tagTableName)/$($Params.name)"
                tagTable = [string]$Params.tagTableName
            }
        }
        'delete_tag' {
            $p = Find-Project $Params.projectPath
            $sw = Get-PlcSoftwareByPath $p $Params.plcSoftwarePath
            $table = @($sw.object.TagTableGroup.TagTables) | Where-Object { (Get-PropSafe $_ 'Name') -eq [string]$Params.tagTableName } | Select-Object -First 1
            if ($null -eq $table) { throw "Tag table not found: $($Params.tagTableName)" }
            $tag = @($table.Tags) | Where-Object { (Get-PropSafe $_ 'Name') -eq [string]$Params.tagName } | Select-Object -First 1
            if ($null -eq $tag) { throw "Tag not found: $($Params.tagName)" }
            $tag.Delete()
            return @{ deleted = $true }
        }
        'compile' {
            $p = Find-Project $Params.projectPath
            $target = 'project'
            $compilable = $p
            if ($Params.targetPath) {
                $sw = Get-PlcSoftwareByPath $p $Params.targetPath
                $compilable = $sw.object
                $target = $sw.path
            }
            $swStart = Get-Date
            $result = $compilable.Compile()
            $messages = @()
            foreach ($m in @($result.Messages)) {
                $messages += [pscustomobject]@{
                    severity = [string](Get-PropSafe $m 'Severity')
                    code = Get-PropSafe $m 'Code'
                    message = [string](Get-PropSafe $m 'MessageText')
                    path = Get-PropSafe $m 'Path'
                }
            }
            $errors = @($messages | Where-Object { $_.severity -eq 'Error' }).Count
            return @{
                success = ($errors -eq 0)
                target = $target
                durationMs = [int]((Get-Date) - $swStart).TotalMilliseconds
                messages = $messages
            }
        }
        'export_blocks' {
            $p = Find-Project $Params.projectPath
            $outDir = [System.IO.Path]::GetFullPath([string]$Params.outputDirectory)
            [void][System.IO.Directory]::CreateDirectory($outDir)
            $files = @()
            foreach ($sw in @(Get-PlcSoftwareList $p)) {
                foreach ($block in @($sw.object.BlockGroup.Blocks)) {
                    $name = [string](Get-PropSafe $block 'Name')
                    $safe = $name -replace '[^\w\-. ]', '_'
                    $file = [System.IO.Path]::Combine($outDir, "$safe.xml")
                    if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force }
                    $exportOptions = [Enum]::Parse([Siemens.Engineering.ExportOptions], 'None')
                    $block.Export((New-Object System.IO.FileInfo($file)), $exportOptions)
                    $files += $file
                }
            }
            return @{ files = $files }
        }
        default { throw "Unknown command: $Cmd" }
    }
}

Write-Log 'Bridge ready'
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
