---
name: tia-portal-v18
description: "通过 tia-portal-v18 MCP 服务（TIA Portal Openness）自动化操作西门子 TIA Portal V18 工程：连接/打开/创建/保存项目、读取硬件树与 PLC 变量、生成并导入 LAD/FB/OB/DB 的 SimaticML XML、制作并导入 HMI 变量表与画面、编译与回读验证、PLCSIM/HMI 仿真调试。用户提到博途、TIA Portal、V18、Openness、S7-1200/1500、梯形图/程序块导入、HMI 画面、变量表、监控表、PLCSIM 仿真时使用本技能。"
agent_created: true
---

# 博途 V18（TIA Portal V18）MCP 自动化技能

本技能把“用 MCP 连接 TIA Portal V18、读写 PLC/HMI 工程并验证”的实战经验沉淀为可复用流程。MCP 覆盖 PLC 工程侧（项目、硬件树、块、变量、编译、导出/导入）；HMI 变量表/画面、监控表/强制表、实例 DB 重建等需按 `references/openness-fallback.md` 用 PowerShell 直接调 Openness（同一套 DLL，已验证）。所有 XML 写法均来自可导入、可编译的真实工程导出样例。

## 0. 前置检查（先做，不要跳过）

1. 确认本机：Windows + TIA Portal V18（含 Openness 选件）+ Node.js ≥ 20；MCP 服务 `tia-portal-v18` 已在 WorkBuddy 连接器/`~/.workbuddy/mcp.json` 配置并信任。
2. 调 `tia_get_status`：要求 `backend=openness`、`dllAvailable=true`；`s7.provider=mock` 表示 S7 在线读写是模拟后端，不能当真实 PLC 用。
3. 调 `tia_connect`（默认 `uiMode=WithoutUserInterface`）。无界面模式与“桌面 TIA 开着同一项目”互斥：先让用户关闭 GUI 里的项目，或改用 `WithUserInterface` 附加已运行实例。
4. 操作前先备份 `.ap18` 所在整个项目目录（`cp -r 项目目录 项目目录_backup_YYYYMMDD`）；结构/块的大改先在项目副本上验证，再写入真实项目。

## 1. 标准闭环（读 → 生成 → 副本验证 → 写入 → 回读）

1. **读现状**：`tia_open_project {path}` → `tia_list_plc_software` → `tia_get_hardware_tree` → `tia_list_blocks` / `tia_list_tag_tables` / `tia_list_tags`。
2. **导出参考**：导出真实块/导出 HMI 画面与变量表，照真实样例写 XML，不要凭记忆猜字段（见 `references/plc-simaticml.md`、`references/hmi-xml.md`）。
3. **生成 XML**：用 `scripts/simatic_lad.py`（LAD 程序块）、`scripts/hmi_screen_gen.py`（HMI 画面）、`scripts/hmi_tags_gen.py`（HMI 变量表）；运行 `scripts/example_demo.py` 可离线产出并自检一套示例 XML。
4. **副本验证**：复制当前项目目录到临时目录 → 在副本上导入 → 编译 0 错 → 保存 → 回读核对。
5. **写入真实项目**：`tia_open_project`（确认无 GUI 占用）→ 导入 → `tia_compile` → `tia_save_project` → `tia_close_project`；HMI 部分用 `scripts/openness_hmi_import.ps1`（带 `-DoCompile -DoSave`）。
6. **回读验证**：重新打开项目，导出修改过的对象逐项核对（块数、标签数、绑定关系、定时器常量、IOField/按钮事件等），而不是只看“保存成功”。

MCP 只能操作“当前已打开或 path 指定的项目”；同一时刻一个 TIA 实例只允许一个程序打开同一项目，脚本/Openness 进程退出前务必 `Dispose()`，否则锁文件残留。操作完成调 `tia_disconnect` 释放 COM 句柄。

## 2. MCP 工具地图（25 个）

| 分组 | 工具 | 说明 |
|---|---|---|
| 会话 | `tia_get_status` / `tia_connect` / `tia_disconnect` | 状态、连接/启动 V18、释放句柄 |
| 项目 | `tia_list_projects` / `tia_open_project` / `tia_create_project` / `tia_save_project` / `tia_close_project` / `tia_export_project` | `path` 用完整 `.ap18` 绝对路径 |
| 工程信息 | `tia_get_hardware_tree` / `tia_list_plc_software` | 设备、CPU、模块、订货号；PLC 与 HMI 软件路径 |
| PLC 块 | `tia_list_blocks` / `tia_get_block_source` / `tia_import_block` | 导出前先编译；导入用 `xmlContent`+`options=override` |
| 变量 | `tia_list_tag_tables` / `tia_list_tags` / `tia_create_tag` / `tia_delete_tag` | 变量表/标签筛选；删除需 `confirm=true` |
| 编译 | `tia_compile` | 返回状态与诊断消息；硬件缺模块时可能仍有 Warning |
| 在线 | `s7_get_info` / `s7_connect` / `s7_disconnect` / `s7_read` / `s7_write` / `s7_read_many` | 绝对地址如 `DB1.DBX0.0`、`MW10`、`IW64`；默认 mock 后端 |

MCP 未覆盖（走 Openness 兜底）：HMI 变量表/画面、HMI 编译、监控表/强制表导入、实例 DB 重建、全部块批量导出、按符号名读 DB 成员。详见 `references/mcp-reference.md` 与 `references/openness-fallback.md`。

## 3. PLC 程序块（SimaticML LAD）要点

- 用 `scripts/simatic_lad.py` 生成 FB/OB：`Net()` 负责 Access/Part/Wire，`block_xml_fb(...)` / `block_xml_ob(...)` 包成完整 `<Document>`；示例见 `scripts/example_demo.py`。
- **TIA 的硬约束**：一个 LAD 网络只能有一条电源线、最多一个 `O`（或）汇合点。多条独立“或”支路不能塞进同一网络，必须拆成多个网络；同一电源线上用同一个触点并联驱动多个线圈/置位线圈是允许的（`parallel_or` / `coils` 辅助函数）。
- 静态变量里 TON 要声明为 `Datatype="TONT"`（XML 中输出 `TON_TIME Version="1.0"`），调用时实例写 `<Instance Scope="LocalVariable">…<Component Name="tInst"/>`，`PT` 用 `tlit("T#10s")`，`Q` 接到静态 Bool；`ET` 接 `OpenCon`。
- 访问全局 DB 成员直接写 `"DB_Param.rSpeedSP"`，`Net.acc` 会自动拆成多个 `<Component>`；DB 块 XML 根为 `SW.Blocks.GlobalDB`，两个 DB 属性必须写成 `DBAccessibleFromOPCUA ReadOnly="true"` / `DBAccessibleFromWebserver ReadOnly="true"`，否则导入报 Missing ReadOnly attribute。
- 导入后、导出前先 `tia_compile`：未编译时 `tia_get_block_source` 会报 `Inconsistent blocks and PLC data types (UDT) cannot be exported`。
- 改 FB 接口后旧实例 DB 可能失效：删除旧实例 DB，再用 Openness `BlockGroup.Blocks.CreateInstanceDB(dbName, true, number, fbName)` 重建（MCP 未暴露，见兜底脚本/参考）。
- 变量：小量用 `tia_create_tag`；批量/带地址/类型/注释的变量表导入用兜底或 SimaticML 变量表导入；删不用的标签时注意 HMI 变量、DB 成员不要误删。

## 4. HMI 变量表与画面要点

- 固定套路：先导出项目里真实 HMI 变量表与画面作模板（`scripts/openness_export.ps1` 或兜底脚本），确认连接名（如 `HMI_连接_1`）、模板名（如 `模板_1`）、已有画面序号与 `Number`。不要假设连接名或模板名。
- HMI 变量表 XML（`Hmi.Tag.TagTable` → `Hmi.Tag.Tag CompositionName="Tags"`）：
  - Bool：`Coding=Binary`、`Length=1`；Real：`Coding=IEEE754Float`、`Length=4`、`HmiDataType/DataType=Real`（不存在名为 Float 的数据类型，写 Float 会被拒）。
  - `ControllerTag` 写 PLC 符号名；DB 成员写 `DB_Param.成员名`。`Connection` 必须指向工程中已存在的 HMI 连接。
  - 导入：`hmi.TagFolder.TagTables.Import(FileInfo, ImportOptions.Override)`（整表覆盖）。
- 画面 XML（`Hmi.Screen.Screen`）：
  - `Number` 必须与已有画面不重复，`LinkList` 里 `Template TargetID="@OpenLink"` 的 `<Name>` 用工程真实模板名；对象放在 `Hmi.Screen.ScreenLayer CompositionName="Layers"` 的 `ObjectList`。
  - 已验证对象：`TextField`、`Rectangle`、`Circle`（Bool 指示灯：`RangeAppearanceAnimation` + `TagElementTrigger RangeTag` + 两个 `Range` 0/1 颜色）、`Button`（事件 `SetBit`/`ResetBit`、`SetBitWhileKeyPressed`、`ActivateScreen`）、`IOField`（`Property ProcessValue` → `TagConnectionDynamic` → `Tag`）。
  - IOField 绑定**不是** `<LinkList><ProcessValue>`；写错会报 `set_ProcessValue is not supported`。`ActivateScreen` 两个参数名必须恰为 `Screen name`（Value 链接）和 `Object number`（`<Value Type="System.Int32">0</Value>`）。
  - 屏幕/变量表导入报错后 `HmiTarget` 句柄会“中毒”，每轮失败后要重新从 `$proj.Devices` 获取 `HmiTarget`。
- **尊重用户已有修改**：若用户改过画面配色/文字，不要用生成器整屏覆盖；先导出当前画面，在其 XML 上做最小增改（例如底部追加导航按钮），再导入。参考 `references/hmi-xml.md` 的“保留配色追加导航”做法。
- HMI 编译：对 `HmiTarget` 反射 `GetService<ICompilable>()` 后 `Compile()`，统计 errors/warnings；MCP 没有 HMI 编译工具，统一用 `scripts/openness_hmi_import.ps1 -DoCompile`。

## 5. 仿真（PLCSIM / HMI Runtime）

- 典型顺序：全部重建编译 → 设起始画面（HMI 画面属性“设为起始画面”，Openness 不暴露）→ PLC_1 开始仿真（PLCSIM，下载 RUN）→ HMI_1 开始仿真。
- **`%I` 输入映像不能用监控表修改**：PLCSIM 每个周期用输入过程映像刷新，修改值立刻变回 False 并显示黄色警告。两条可行路径：
  1. 程序内“仿真投入”模式（推荐，无需强制表）：增加一个 HMI 可写的 `HMI_Sim` M 位，把关键现场输入 `S_x` 先映射成 `E_x = S_x OR HMI_Sim`，仿真投入时再把模拟量监测 MD 标签用 Move 写成正常值并自动复位 ESD 锁存。HMI 按钮执行 `SetBit`/`ResetBit` 或 `SetBitWhileKeyPressed`。
  2. 强制表（GUI 建）：`监控与强制表 → 添加强制表`，填符号名/强制值，先“启用监视”再“启用强制”；运行中改强制值需重新启用强制。Openness 不能创建强制表，只能导入其 XML（格式见参考）。
- MD/DB 模拟量可用监控表（`PlcWatchTableEntry`：`ModifyValue`、`ModifyTrigger=OnceOnlyAtStart`、`MonitorTrigger=Permanent`）修改；`ModifyIntention` 只读不要写。MCP/Openness 的 `Entries.Create()` 会抛 NonRecoverableException，改用 XML `WatchTables.Import`。
- 时序“每步至少亮 1 秒可看清”：在状态转移前加 TON 最小保持定时器，或把瞬时步并行加入该 TON 输出；不要直接把扫描周期级跳步当可观察步。
- 在线读写用 `s7_read/s7_write`（`TIA_S7_PROVIDER=s7net` + 机器上有 `S7.Net.dll` 时才连真机），写操作前确认对象与工业安全。详见 `references/simulation-guide.md`。

## 6. 高频故障速查

| 现象 | 原因与处理 |
|---|---|
| `tia_open_project` 报 Project file not found，路径中文乱码 | 桥接 PowerShell 未设 UTF-8 输入编码；脚本顶部设 `[Console]::InputEncoding/OutputEncoding=[Text.UTF8Encoding]::new($false)`（本仓库桥接已修复） |
| `tia_list_blocks` 报 No PLC software found | 设备遍历用了不存在的 SoftwareController；应反射 `GetService<SoftwareContainer>()` 递归设备项（已修复） |
| 导入 DB 报 Missing ReadOnly attribute | `DBAccessibleFromOPCUA` / `DBAccessibleFromWebserver` 缺少 `ReadOnly="true"` |
| `tia_get_block_source` 导出失败 Inconsistent blocks | 项目/块未编译；先 `tia_compile` |
| 屏幕导入报 `set_ProcessValue not supported` / `Tag attribute not supported` | IOField 绑法或属性集错误；按 `references/hmi-xml.md` 的 ProcessValue→TagConnectionDynamic 写法，并精简属性 |
| Real 型 HMI 变量导入报 Coding 相关错误 | `Coding` 必须是 `IEEE754Float`，不能是 `Binary`；也没有 `Float` 数据类型名 |
| 画面导入报 Invalid number of parameters（ActivateScreen） | 参数名必须是 `Screen name` 与 `Object number`，后者为 `<Value Type="System.Int32">0</Value>` |
| 一个网络里放多组独立 OR 被拒 | “程序段中只能包含一个电源线/元素必须根据电流排序”；拆网络，一网络一电源线一个 O |
| 编译 Warning：未配置硬件上不存在的输入输出 | 程序用了 `%QW64~70` 等但硬件未组态 AO 模块；硬件配置相同时属预期，加模块后消除 |
| 导入失败后后续操作都报空引用 | 句柄中毒；重新获取 `HmiTarget`/`PlcSoftware`，不要复用失败后的对象 |

## 7. 资源索引

- `references/mcp-reference.md`：MCP 服务安装/环境变量/25 个工具参数与返回、已修复的桥接问题。
- `references/plc-simaticml.md`：LAD/DB/变量/监控表/强制表 XML 结构、实例 DB 重建、约束与示例。
- `references/hmi-xml.md`：HMI 变量表、画面对象（按钮/灯/IOField/Switch/导航）XML 写法与导入导出流程、保留用户配色做法。
- `references/openness-fallback.md`：PowerShell 直接调 Openness 的反射写法（GetService、HmiTarget、编译、导入导出）与常用脚本说明。
- `references/simulation-guide.md`：PLCSIM/HMI 仿真流程、强制表 vs 监控表、仿真投入模式、S7 在线读写。
- `scripts/simatic_lad.py`、`scripts/hmi_screen_gen.py`、`scripts/hmi_tags_gen.py`、`scripts/example_demo.py`：可复用的 XML 生成库与演示。
- `scripts/openness_export.ps1`、`scripts/openness_hmi_import.ps1`：MCP 未覆盖部分的兜底脚本。
- `assets/examples/`：由 `example_demo.py` 生成的示例 XML（可对照手改）。
