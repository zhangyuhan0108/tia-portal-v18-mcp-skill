# Openness 兜底（PowerShell 直调 Siemens.Engineering.dll）

MCP 覆盖 PLC 工程侧；HMI、监控表、强制表、实例 DB 重建、批量导出等需要 PowerShell 直接调 Openness。以下均为 TIA V18 + 无界面模式实测可用写法。

## 1. 启动前置

```powershell
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding  = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$dll = 'D:\Program Files\Siemens\Automation\Portal V18\PublicAPI\V18\Siemens.Engineering.dll'
[void][System.Reflection.Assembly]::LoadFrom($dll)
```

- 请使用 **Windows PowerShell 5.1（x64）** 且当前用户对 TIA 项目目录有读写权限；与桌面 TIA 同一时间只能有一个程序打开同一项目。
- 操作前备份整个项目目录；大改先在副本上验证。
- 无论成功失败都要在 `finally` 中 `$proj.Dispose(); $tia.Dispose()`，否则遗留锁。
- 启动 TIA 实例：
  ```powershell
  $tia = New-Object 'Siemens.Engineering.TiaPortal' -ArgumentList ([Siemens.Engineering.TiaPortalMode]::WithoutUserInterface)
  $proj = $tia.Projects.Open((New-Object System.IO.FileInfo($ProjectPath)))
  ```
  错误写法 `[Siemens.Engineering.TiaPortalMode]::WithoutUserInterface` 拼写/大小写以 DLL 枚举为准（`WithUserInterface` / `WithoutUserInterface`）。

## 2. 反射取 Service（V18 踩坑重点）

```powershell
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
```

- **用 `SoftwareContainer`，不是 `SoftwareController`**：`IEngineeringObject` 无泛型 `GetService<T>()` 时通过反射复制该方法；直接 `$item.GetService([Type])` 不是合法重载会失败。
- 找 HMI：`foreach ($dev in @($proj.Devices)) { Find-Software $dev ([Siemens.Engineering.Hmi.HmiTarget]) }`；找 PLC：换成 `[Siemens.Engineering.SW.PlcSoftware]`。
- `HmiTarget` 常用成员：`ScreenFolder.Screens`（画面导入/导出/枚举）、`TagFolder.TagTables`（变量表导入/导出）、`ScreenFolder.Screens.Import(FileInfo, ImportOptions.Override)`、`screen.Export(FileInfo, ExportOptions.WithDefaults)`、`Compile()`（经 ICompilable）。V18 中 `HmiTarget.Connections` 枚举恒为 0，无创建连接 API。

## 3. 编译（PLC / HMI 通用）

```powershell
$svc = Get-ServiceObject $hmi ([Siemens.Engineering.Compiler.ICompilable])   # 或 $plc
$r = $svc.Compile()
Write-Output ("state=" + $r.State)
foreach ($m in @($r.Messages)) {
    $sev = ''; $txt = ''; $path = ''
    try { $sev = [string]$m.Severity } catch {}
    try { $txt = [string]$m.MessageText } catch { try { $txt = [string]$m.Message } catch {} }
    try { $path = [string]$m.Path } catch {}
    Write-Output ("[$sev] $path | $txt")
}
```

- `$r.State` 常见值：`Success`、`Warning`（有警告无错误）、`Error`/`Failure`；分别统计 messages 中 `Severity` 含 `Error`/`Warning` 的数量作为判据更稳。
- 编译消息可能嵌套（`$m.Messages` 子集合），统计时递归展开；典型警告如“使用了未在硬件中配置的输入/输出”（程序用了 `%QW64` 但 CPU 未组态 AO 模块）。

## 4. 带脚本的执行方式

### `scripts/openness_export.ps1`
参数：`-ProjectPath <ap18>`、`-OutDir <目录>`；导出：
- 所有 PLC 块 XML（按 `序号_块名.xml`）
- 所有 HMI 画面 XML（`screen_XX_画面名.xml`）
- 所有 HMI 变量表 XML（`tags_HMI变量表名.xml`）
- 终端打印设备、硬件、块清单摘要；只读打开不保存，不修改工程。

### `scripts/openness_hmi_import.ps1`
参数：`-ProjectPath <ap18>`、`-HmiTagsXml <xml>`（可选，导入并覆盖整张变量表）、`-ScreenXmls <xml...>`（可多个，逐个导入）、`-DoCompile`、`-DoSave`。
- 每个画面导入失败会 `break` 并打印异常链（`Dump-Ex`），退出码非 0；失败后脚本已重新 `Get-Hmi`，避免句柄中毒导致后续全部失败。
- 导入前请先在副本试跑；`-DoSave` 才写盘；建议同时传 `-DoCompile` 确认 HMI 编译 0 错。

运行示例：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\openness_hmi_import.ps1 `
  -ProjectPath "C:\Users\me\Documents\Automation\项目1\项目1.ap18" `
  -HmiTagsXml ".\out\hmi_tags.xml" -ScreenXmls ".\out\screen_main.xml" -DoCompile -DoSave
```

## 5. 实例 DB 重建（MCP 未暴露）

```powershell
$plc = Find-Software $dev ([Siemens.Engineering.SW.PlcSoftware])
$old = $plc.BlockGroup.Blocks | Where-Object { $_.Name -eq 'DB_CCPP' }
if ($old) { $old.Delete() }
$db = $plc.BlockGroup.Blocks.CreateInstanceDB('DB_CCPP', $true, 1, 'FB_CCPP')
```

- 参数依次：实例 DB 名、是否覆盖同名（`true`）、DB 编号（Int）、对应 FB 名。
- 删除块前确认没有 HMI/其它块引用它，否则编译会报错；重建后重新 `Save()`。
- 标签清理：遍历 `$plc.TagFolder`（或默认 TagTable 的 `.Tags`）匹配不在目标清单的标签并 `$tag.Delete()`；不要删掉仍被 HMI 变量表引用的标签。
- 批量标签导入：可用 `TagTable` 的 XML 导入（与 HMI 变量表类似的 Export→改→Import 流程）；修改前先 `TagTable.Export` 拿到真实格式，不要猜字段。

## 6. 锁与并发

- 同一 `.ap18` 不能被桌面 TIA 与本脚本同时打开：写入前先确认桌面已关闭项目或关闭 TIA。
- 脚本崩溃可能遗留 `powershell.exe` 或锁文件；再次运行前检查是否有残留的 TIA/PLCSIM 进程，必要时等其退出后再试。
- `WithoutUserInterface` 启动 TIA 通常要 20~60 秒；批量操作合并到一个脚本一次会话完成，避免反复启动。
- 每次调用 MCP 工具是独立请求，但 MCP 的 Openness 后端复用同一个桥接进程和已打开的 TIA 实例；使用 MCP 与直接脚本不要交叉写同一个项目。
