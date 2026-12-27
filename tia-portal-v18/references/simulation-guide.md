# PLCSIM 与 HMI 仿真调试指南

## 1. 仿真启动流程（TIA Portal V18 + PLCSIM V18 + WinCC Runtime Advanced）

1. TIA 中打开项目（不要在其它程序占用时打开），全项目编译：右键项目 → 编译 → 全部重建（PLC 与 HMI 均需 0 错）。
2. 给 HMI 设置起始画面：项目树 `HMI_1 [HMI_RT_x] → 画面` 右键目标画面 → **设为起始画面**。Openness 不暴露“起始画面”的写接口，必须在 GUI 里设一次；否则仿真只显示空的“根画面”（若根画面为空，用户会以为界面没反应）。
3. 启动 PLC 仿真：右键 `PLC_1 → 开始仿真` → PLCSIM 启动 → 下载预览点“装载” → CPU 进入 RUN（绿色）。
4. 启动 HMI 仿真：右键 `HMI_1 → 开始仿真` → 弹出 800×480 运行窗口。
5. 如 HMI 仿真窗口连不上 PLC：确认 PLCSIM 在 RUN、CPU 与 HMI 的集成连接存在（`HMI_连接_1`），关闭 HMI 运行窗口重开一次。

## 2. 为什么仿真里 `%I` 改不动，以及两条解决路

PLCSIM 中 CPU 的输入过程映像（`%I0.0`、`%IW64`…）每个扫描周期从“过程映像输入区”刷新，外部没有真实信号时恒为 0/False。**监控表“启用修改”写 `%I` 位会立刻被刷回**（表格行尾出现黄色警告三角），不能作为长期输入源。模拟量 MD（`%MD112` 等）不受此限制，监控表修改有效。

### 方案 A：程序内“仿真投入”模式（推荐，无强制表）

思路：增加一个 HMI 可写 M 位 `HMI_Sim`，在程序最前面把关键现场输入替换为“有效值”：

```
E_ESD_NC        = S_ESD_NC OR HMI_Sim
E_GasPress_OK   = S_GasPress_OK OR HMI_Sim
...（其余现场输入同理）
```

- 原逻辑中所有用 `S_xxx` 的地方改引用 `E_xxx`；`HMI_Sim=0` 时与原程序完全等价。
- 仿真投入时，把模拟量监测 MD（燃气压力、滑油压力、轴承温度、排烟温度、汽包水位、主蒸汽压力等）用 `Move` 写成正常值，避免上电 0 值误报低压/低温；如初始化只在首次扫描装载（`InitDone`），需在仿真网络里每周期持续写，避免旧 PLCSIM 实例残留 `InitDone=1` 导致初值没装载。
- 仿真投入的上升沿（`PBox` 检测 `SimEdge`）并入复位指令，一次性清掉旧的报警锁存/跳闸步（如 ESD_Trip、Step9），用户点【仿真投入】即自动回到待机步；不需要强制表，也不需要监控表。
- HMI 上配套按钮：`仿真投入`（`SetBit HMI_Sim`）、`仿真退出`（`ResetBit HMI_Sim`）；操作按钮用 `Press→SetBit`、`Release→ResetBit` 或 `SetBitWhileKeyPressed`。
- 适合课程演示、答辩演示、连续重复启停；对真实 I/O 联锁测试，上线前把 `HMI_Sim` 强制为 0。

### 方案 B：强制表（可在 GUI 手动搭，或导入 XML 初值）

- 项目树 `PLC_1 → 监控与强制表 → 添加强制表`，把变量拖进表，在“强制值”列填值，先点 **启用监视** 再点 **启用强制**（确认对话框点“是”）。
- 强制生效后行会显示强制标记；试图用监控表改被强制的位会提示冲突，先禁用强制。
- 运行中修改强制值：双击“强制值”单元格改值回车 → 重新点 **启用强制/立即强制**。
- Openness/API 不能创建强制表（`Entries.Create()` 不可用，只能通过 XML 导入现成的强制表结构）；优先让用户在 GUI 里建。
- 强制表的 XML 结构见 `references/plc-simaticml.md` 第 6 节（`SW.WatchAndForceTables.PlcForceTable` + `PlcForceTableEntry`，`ForceValue`）。导入方法 `$plc.WatchAndForceTableGroup.ForceTables.Import(...)`（使用前先在小副本验证）。
- 实验结束务必禁用强制，避免输入被长期钉死。

### 方案 C：真机/PLCSIM Adv. + S7 在线读写

- MCP 的 `s7_connect` / `s7_read` / `s7_write` 使用 S7.Net 协议（端口 102）。默认 `TIA_S7_PROVIDER=mock` 是内存模拟，要操作真机需设置 `TIA_S7_PROVIDER=s7net` 并在 `mcp-server/bridge/` 放 `S7.Net.dll`。
- S7-1200 需在 TIA 设备属性里允许 PUT/GET 访问；连接时 `cpuType:"S71200"`、`rack:0`、`slot:1`（S7-300/400 用 `rack:0, slot:2`）。
- 地址示例：`DB1.DBX0.0`（Bool）、`DB1.DBD0`（Real）、`MW10`、`IW64`、`M31.6`、`QW64`。`s7_write` 写位时保留同字节其余位。
- 即使能在线写 `%I`？注意：写物理输入区与写输入过程映像不同，写后可能被过程映像刷新覆盖；仿真优先用方案 A/B，不要在真实生产设备上做写测试。
- 工业安全：任何写 PLC 操作前确认对象、停机风险与授权；不要在真实机组上验证课程逻辑。

## 3. 监控表（Watch table）正确用法（仅 MD/DB/`%M` 有效）

- 空监控表用 `WatchTables.Create(name)` 或导入只含表头的 XML；随后用 XML 导入填行（`SW.WatchAndForceTables.PlcWatchTable`，见 `plc-simaticml.md`）。
- 每行关键属性：`Address`（符号名或绝对地址，如 `rGasPress`/`%MD112`）、`DisplayFormat`（`Bool`/`Float`/`DEC_signed`）、`Name`；要修改则加 `ModifyValue` + `ModifyTrigger=OnceOnlyAtStart`；监视触发 `MonitorTrigger=Permanent`。
- GUI 操作：双击打开表 → 启用监视（眼镜）→ 启用修改 → 选中行“立即修改”。`OnceOnlyAtStart` 只在开始监视瞬间触发一次，运行中改值后需手动“立即修改”。
- 若要加只监视的诊断行（如 `HMI_Start`、`ESD_Trip`、`Step0`、`MachineRunning`），不要填 `ModifyValue`。
- 不要把 `%I`/`%IW` 行放进监控表当“输入控制”依赖它；它只适合诊断看一眼（且会很快被刷回）。

## 4. 常见仿真现象与判断

| 现象 | 可能原因 |
|---|---|
| 点 HMI【复位】画面无变化、Step9 红 | 存在未消除的报警（如 `%I` 全 0 导致 `AL_ESD`/`AL_GasLow`/`AL_LubeLow`）；复位条件要求所有报警消失。检查监控表监视值与 MD 初值，或使用仿真投入自动清锁存 |
| 复位后 Step0 亮、点【启动】后卡住不动 | 启动允许条件不满足（滑油泵反馈、滑油压力、燃气压力等现场输入为 0 或模拟量 0 报警）；用仿真投入或在强制/监控表补齐 |
| 某步亮灭太快看不到 | 该步是瞬时转移（扫描周期级）或延时过短；给转移条件加 TON 最小保持时间（如每步 1 s），或在 HMI 留显示锁存；不要期望人眼看到扫描周期级的步 |
| HMI 按钮点了没反应 | 按钮事件绑定变量名与 HMI 变量表不一致；HMI 变量 `ControllerTag` 指向错误 PLC 标签；HMI 与 PLC 连接断开（仿真时看 HMI 运行窗口连接状态） |
| 仿真重启后初始化值没装载 | 首次扫描标志 `InitDone` 在旧 PLCSIM 实例中仍为 1；重新启动 PLCSIM 下载或在仿真模式网络中每周期覆盖模拟量（不要依赖初始化网络每次都跑） |
| IOField 数值一直 0 | 变量未绑定（ProcessValue 链接错）、PLC 变量未写值、或 Real/Bool 类型不匹配（HMI 变量 Coding 错） |
| 编译有警告但无错误 | 常见为程序使用 `%QW64+` 但硬件未组态 AO 模块；如果只是程序演示可不处理，但交付前建议在硬件目录加对应模块或核对 I/O 地址 |

## 5. 推荐演示节奏（以 HMI 操作为主的仿真）

1. 仿真投入（自动清锁存/报警）→ 2. 启动 → 3. 观察步序灯按设定的最小保持时间依次点亮（用于看清每一步）→ 4. 到运行步后看输出指示灯与数值框 → 5. 停机 → 观察后处理/回零 → 6. 仿真退出模拟急停 → 7. 再仿真投入复位，可重复演示。

若能在程序中为关键输入/模拟量提供仿真初值（而不是依赖临时强制表），演示最稳定、对用户操作要求最低；但必须在文档中写明真实运行时 `HMI_Sim=0` 的等价性，避免误导。
