# tia-portal-v18 MCP 服务参考

## 1. 组成与安装

```
mcp-server/                 # 随本仓库附带的 MCP 服务源码（TypeScript）
  src/                      # 工具注册、后端抽象（mock / openness）、S7 地址解析
  bridge/TiaOpennessBridge.ps1   # 常驻 PowerShell 桥接器（加载 Siemens.Engineering.dll）
  bridge/S7NetBridge.ps1         # 可选：S7.Net.dll 在线读写桥接
  tests/smoke.test.mjs
  package.json              # @modelcontextprotocol/sdk + zod，Node >= 20
```

构建与自测（本机无需 TIA 也能跑 mock 单测）：

```bash
cd mcp-server
npm install
npm test        # 8/8 smoke tests
npm run build   # 输出 dist/index.js
```

注册到支持 stdio MCP 的客户端（WorkBuddy 写入 `~/.workbuddy/mcp.json` 的 `mcpServers`；其他客户端同理）：

```json
{
  "mcpServers": {
    "tia-portal-v18": {
      "command": "node",
      "args": ["C:\\path\\to\\mcp-server\\dist\\index.js"],
      "env": {
        "TIA_MCP_BACKEND": "openness",
        "TIA_PORTAL_VERSION": "V18",
        "TIA_OPENNESS_DLL": "D:\\Program Files\\Siemens\\Automation\\Portal V18\\PublicAPI\\V18\\Siemens.Engineering.dll",
        "TIA_OPENNESS_UI": "WithoutUserInterface",
        "TIA_S7_PROVIDER": "mock",
        "TIA_MCP_LOG_LEVEL": "warn"
      }
    }
  }
}
```

环境变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `TIA_MCP_BACKEND` | `mock` | `openness` 才真正调用 TIA；`mock` 为内存演示后端 |
| `TIA_PORTAL_VERSION` | `V18` | 目标博途版本 |
| `TIA_OPENNESS_DLL` | 见 `src/config.ts` | `Siemens.Engineering.dll` 绝对路径，按本机安装位置修改 |
| `TIA_OPENNESS_UI` | `WithoutUserInterface` | 无界面自动化；`WithUserInterface` 显示/附加 GUI 实例 |
| `TIA_S7_PROVIDER` | `mock` | `mock` 不碰真实 PLC；`s7net` 需要 `bridge/` 旁放 `S7.Net.dll`（及依赖）才连真机 |
| `TIA_MCP_LOG_LEVEL` | `warn` | 日志级别 |
| `TIA_MCP_BRIDGE_TIMEOUT_MS` | `120000` | 单次桥接命令超时；首次启动 TIA/大项目导入编译可调大到 300000+ |

## 2. 架构要点

- MCP 服务为 stdio 单进程 Node；`openness` 后端按需拉起并复用一个常驻 `powershell.exe` 桥接进程（JSON-lines 请求/响应），桥接器首次使用时才加载 Openness DLL，避免每次工具调用都启动/退出 TIA。
- 设备软件获取统一走反射 `GetService<SoftwareContainer>()`，然后 `$container.Software` 判断类型（`PlcSoftware` / `HmiTarget`）。**不要用 `SoftwareController`**（部分版本/路径不存在，曾导致 `tia_list_blocks` 报 No PLC software found、`tia_list_plc_software` 返回空对象）。
- 所有桥接脚本与 PowerShell 兜底脚本顶部都要设置 UTF-8：
  ```powershell
  [Console]::InputEncoding  = [System.Text.UTF8Encoding]::new($false)
  [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
  $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
  ```
  否则中文项目路径经 stdio 传入会变成乱码（`项目1` → `椤圭洰1`），`open_project` 报 Project file not found。

## 3. 25 个 MCP 工具

### 会话与项目

| 工具 | 关键参数 | 返回 / 备注 |
|---|---|---|
| `tia_get_status` | — | `backend`、`portalVersion`、`openness{connected,uiMode,dllPath,dllAvailable}`、`projects[]`、`s7{...}`、`capabilities[]` |
| `tia_connect` | `uiMode?` | 启动/连接 TIA；成功后 `openness.connected=true` |
| `tia_disconnect` | — | 释放所有项目与 TIA COM 句柄；返回 `{ok:true}` |
| `tia_list_projects` | — | 已打开项目 `{name,path}[]` |
| `tia_open_project` | `path`（`.ap18` 绝对路径）, `upgrade?` | `{path,directory,name,dirty}`；GUI 占用/其他实例锁定会抛错 |
| `tia_create_project` | `directory`, `name` | 在目录下创建并打开新项目 |
| `tia_save_project` | `path?` | 保存当前或指定项目 |
| `tia_close_project` | `path?` | 关闭并释放指定项目，不保存未保存修改 |
| `tia_export_project` | `outputDirectory` | 导出项目结构与程序块 XML 到目录，返回主文件与字节数 |

### 信息读取

| 工具 | 关键参数 | 返回 / 备注 |
|---|---|---|
| `tia_get_hardware_tree` | — | 递归树：`name/type/typeIdentifier/orderNumber/path/children`；可看 CPU 型号（如 `6ES7 214-1AG40-0XB0/V4.6`）与是否缺 AI/AO/CM 模块 |
| `tia_list_plc_software` | — | `{name,deviceName,path}[]`（如 `PLC_1`、`HMI_RT_1`）；后续工具的 `plcSoftwarePath` 可省略，默认取第一个 PLC |
| `tia_list_blocks` | `type?`（OB/FB/FC/DB/UDT）、`projectPath?`、`plcSoftwarePath?` | `{name,number,type,language,path,plcSoftwarePath}[]` |
| `tia_get_block_source` | `blockPath`、`plcSoftwarePath?` | 导出 SimaticML XML 字符串；**先编译**，否则报 `Inconsistent blocks and PLC data types (UDT) cannot be exported` |
| `tia_list_tag_tables` | `projectPath?`, `plcSoftwarePath?` | `{name,path,tagCount}[]` |
| `tia_list_tags` | `tagTableName?`, `filter?`, `projectPath?`, `plcSoftwarePath?` | 标签名称、数据类型、地址、注释 |

### 写入与编译

| 工具 | 关键参数 | 返回 / 备注 |
|---|---|---|
| `tia_import_block` | `xmlContent`（完整 SimaticML 字符串）, `options?`（`none`/`override`，默认 override）, `projectPath?`, `plcSoftwarePath?` | 导入 FB/FC/OB/DB/UDT；XML 必须含 `<Document><Engineering version="V18"/>…`；同名块被覆盖 |
| `tia_create_tag` | `tagTableName`, `name`, `dataType`, `address`, `comment?`, `projectPath?`, `plcSoftwarePath?` | 新建 PLC 变量（地址如 `M31.0`、`MW10`、`I0.0`） |
| `tia_delete_tag` | `tagTableName`, `tagName`, `confirm:true` | 删除变量，必须显式确认 |
| `tia_compile` | `projectPath?`, `targetPath?` | `{state, messages[]}`；省略 `targetPath` 编译整个项目（PLC+HMI 都编译）。硬件组态缺失模块时可能状态 Warning 且 0 Error |

### S7 在线读写

| 工具 | 关键参数 | 备注 |
|---|---|---|
| `s7_get_info` | — | 当前连接参数、provider、连接状态 |
| `s7_connect` | `ip`, `rack?`(0), `slot?`(1), `port?`(102), `cpuType?`(S71500) | S7-1200 传 `cpuType:"S71200"`；S7-300/400 通常 `rack=0, slot=2` |
| `s7_disconnect` | — | 断开在线连接 |
| `s7_read` | `address`, `dataType?` | 返回解码值、原始十六进制（大端）、字节长度；地址如 `DB1.DBX0.0`、`DB1.DBD0`、`M31.6`、`IW64` |
| `s7_write` | `address`, `value`, `dataType?` | 位写入保留同字节其它位；真实 PLC 写前务必确认安全 |
| `s7_read_many` | `items[]`（1~100 项，每项 `{address,dataType?}`） | 单项失败返回该项 `error`，不中断其它读取 |

`dataType` 取值：`bool, byte, word, dword, int, dint, real, lreal, string`。默认 `TIA_S7_PROVIDER=mock` 时这些工具只操作内存示例数据，不接触现场设备。

## 4. 已知现象与排查

| 现象 | 原因 / 解决 |
|---|---|
| `open_project` 路径中文乱码 | 桥接脚本缺 UTF-8 输入编码；补 `[Console]::InputEncoding` 三项（已在附带 `bridge/TiaOpennessBridge.ps1` 修复） |
| `tia_list_plc_software` 返回 `[{}]` 或 `list_blocks` 找不到 PLC | 设备遍历逻辑/`SoftwareContainer` 问题；使用附带版本（`Find-SoftwareInItem` 已改为 `SoftwareContainer` 递归） |
| `get_block_source` 导出报 Inconsistent blocks | 项目/块未编译；先 `tia_compile` |
| 工具调用超时 | 首次启动 TIA、导入大块、编译整个项目耗时较长；调大 `TIA_MCP_BRIDGE_TIMEOUT_MS`；关闭桌面 TIA 释放项目 |
| 报项目被锁定/无法打开 | 桌面 TIA 正打开同一项目，或上次脚本异常退出残留锁；关闭 GUI、确认无残留 `powershell.exe` 桥接进程后再试（脚本必须 `Dispose()`） |
| HMI 画面/变量表、监控表、强制表、实例 DB 操作无对应工具 | MCP 只覆盖 PLC 工程；按 `references/openness-fallback.md` 用 PowerShell 直接调 Openness |
| 调用 `tia_import_block` 大 XML 失败 | 先确认 XML 根是 `Document`+`Engineering version="V18"`，控制字符已转义；中文文本用 UTF-8；分块导入（FB 先于 OB1），每次导入后编译验证 |

## 5. 最小调用序列（示例）

```
tia_get_status → tia_connect → tia_open_project {path}
→ tia_list_plc_software → tia_list_blocks → tia_compile
→ tia_get_block_source {blockPath:"Main"}       # 查看真实 XML 写法
→ tia_import_block {xmlContent:"<Document>…"}   # 导入 FB / DB / OB
→ tia_compile                                    # 0 错
→ tia_save_project → tia_close_project → tia_disconnect
```
