# PLC 程序块（SimaticML XML）写法与约束

以下结构均来自 TIA Portal V18 实际导入成功并通过编译的 XML。

## 1. LAD 网络的基本约束（重要）

TIA 对 LAD 的校验很严格，踩过两次坑：

- **一个网络只能有一条电源线 `<Powerrail />`**。多组互不相关的并联支路共用多条电源线会被拒：
  `程序段中只能包含一个电源线` / `元素必须根据电流排序`。
- **一个网络只能有一个 `O`（或）汇合点**。想在一个网络里放 9 组独立 `A OR B -> 线圈` 会被拒；必须拆成 9 个网络。
- **同一个电源线、同一个 `O` 输出可以并联驱动多个线圈**（多线圈输出）或同时驱动普通线圈、置位线圈、复位线圈，这是允许的合并方式。

可用的合并手法（实际验证）：
- `NC InitDone` 同时驱动多个 `Move` 与一个 `SCoil InitDone`；
- 10 个报警并联进一个 `O(card=10)`，输出同时驱动 `Coil Y_Alarm_Horn` 与 `SCoil ESD_Trip`；
- 一个 `FuelEnable` 触点同时驱动 `Y_GasShutoff` 与 `Y_GasCtrl_Enable` 两个线圈。

## 2. `scripts/simatic_lad.py` API

```python
from simatic_lad import Net, block_xml_fb, block_xml_ob

n = Net()
# 访问：全局变量 / 局部静态变量 / 字面量 / 时间字面量
a = n.acc("S_Start", "GlobalVariable")
b = n.acc("DB_Param.rSpeedSP", "GlobalVariable")   # 含 "." 会自动拆成两级 Component
m = n.acc("InitDone", "GlobalVariable")
lit = n.lit("3000.0")          # LiteralConstant
t = n.tlit("T#10s")            # TypedConstant (Time)

c = n.contact(a)               # 常开；n.contact(a, neg=True) 常闭
p = n.pbox(n.acc("SimEdge", "GlobalVariable"))    # 上升沿(PBox)
o = n.logic_o(2)               # O 汇合，card 为分支数
cmp_ = n.compare("Ge", "Int", x, y)  # Eq/Ne/Gt/Ge/Lt/Le; SrcType 如 Int/DInt/Real
box = n.arith("Mul", "Real", in1, in2, out)        # Add/Sub/Mul/Div
cv = n.convert("Real", "Int", in_acc, out_acc)     # 转换（AO 用）
mv = n.move(n.lit("3.0"), n.acc("rGasPress", "GlobalVariable"))
q = n.coil(n.acc("Y_Pump", "GlobalVariable"), "Coil")  # Coil/SCoil/RCoil
ton = n.ton(["tDelay"], n.tlit("T#5s"))            # 局部静态 TON，实例名 tDelay
```

接线方法（`wire` 的参数是 pins）：

| 写法 | 含义 |
|---|---|
| `n.wire(("P",), ("N", part, "in"))` | 电源线 → 元件输入脚 |
| `n.wire(("N", p1, "out"), ("N", p2, "in"))` | 元件输出 → 下一元件输入 |
| `n.wire(("N", p, "out"), ("OC",))` | 输出悬空（如 TON.ET） |
| `n.wire(("I", acc), ("N", part, "pin"))` | 访问对象 → 元件引脚（`contact`/`compare` 等已自动做） |
| `n.wire(("N", part, "pin"), ("I", acc))` | 元件输出 → 访问对象（`move` 已自动做） |

常用引脚名：`Contact`：`in`→`out`；`Coil/SCoil/RCoil`：`in`；`O`：`in1..inN` → `out`；`TON`：`IN`、`PT`、`Q`、`ET`；`Compare`：`pre`、`in1`、`in2`、`out`；`Move`：`en`、`in`、`out1`；`Arith`：`en`、`in1`、`in2`、`out`。

辅助函数（`scripts/example_demo.py` 里也有演示）：
- `chain(n, [("NO","S_Start",G), ("NC","S_Stop",G)])` 串联，返回 `(uid, 输出脚)`；
- `parallel_or(n, [[("NO","S_Start",G)], [("NO","HMI_Start",G)]], out_specs=[("Coil","Cmd_Start",G)])` 并联或，一个 O 输出到线圈/置位线圈；
- `coils(n, src, [("Coil","Y_A",G), ("Coil","Y_B",G)])` 一个输出驱动多线圈。

完整 FB/OB 包装：

```python
xml_fb = block_xml_fb("FB_Motor", 3, [("启停自锁", net1), ("延时", net2)],
                      static_members=[("tDelay", "TONT"), ("RunDelay", "Bool")],
                      temp_members=[("tTmp", "Bool")],
                      comment="演示 FB")
xml_ob = block_xml_ob("Main", 1, [("调用 FB_Motor", call_net)], comment="")
```

生成结果要点：
- FB 根：`<SW.Blocks.FB ID="0">`，`<Interface><Sections xmlns="...(Interface/v5)">` 含 `Input/Output/InOut/Static/Temp/Constant` 六个 Section；
- TON 静态成员输出为 `<Member Name="tDelay" Datatype="TON_TIME" Version="1.0" />`（输入参数用 `("tDelay","TONT")`）；
- OB 根：`<SW.Blocks.OB ID="0">`，只有 `Temp/Constant` Section，必须带 `<SecondaryType>ProgramCycle</SecondaryType>`（OB1 主循环）；
- 每个网络是 `<SW.Blocks.CompileUnit ID="…" CompositionName="CompileUnits">`，内嵌 `FlgNet`（命名空间 `http://www.siemens.com/automation/Openness/SW/NetworkSource/FlgNet/v4`）和标题 `MultilingualText CompositionName="Title"`，语言 `LAD`；
- 所有 ID 用十六进制字符串且全文件唯一。

## 3. 导入方式（MCP）

```
tia_import_block {
  "xmlContent": "<Document>…完整 XML 文本…</Document>",
  "options": "override"
}
```
- 单次导入一个块；建议顺序：全局 DB → FB/FC → OB。
- 若已有同名块被覆盖后编译报错，先 `tia_compile` 看消息定位（用 `check_compile_msg` 式递归展开 `Messages` 的嵌套警告/错误）。
- 快速验证一个 XML 能否被接受：先写进项目**副本**导入并编译，不要直接覆盖真实项目。

## 4. 全局 DB（`DB_Param` 类参数集中管理）

已验证可导入的结构（TIA V18 实测，成员写法取自实际工作文件）：

```xml
<Document>
  <Engineering version="V18" />
  <SW.Blocks.GlobalDB ID="0">
    <AttributeList>
      <AutoNumber>true</AutoNumber>
      <DBAccessibleFromOPCUA ReadOnly="true">true</DBAccessibleFromOPCUA>
      <DBAccessibleFromWebserver ReadOnly="true">true</DBAccessibleFromWebserver>
      <HeaderAuthor />
      <HeaderFamily />
      <HeaderName />
      <HeaderVersion>0.1</HeaderVersion>
      <Interface><Sections xmlns="http://www.siemens.com/automation/Openness/SW/Interface/v5">
  <Section Name="Static">
    <Member Name="tPurgeS" Datatype="Time" Remanence="NonRetain" Accessibility="Public"><AttributeList><BooleanAttribute Name="ExternalAccessible" SystemDefined="true">true</BooleanAttribute><BooleanAttribute Name="ExternalVisible" SystemDefined="true">true</BooleanAttribute><BooleanAttribute Name="ExternalWritable" SystemDefined="true">true</BooleanAttribute></AttributeList><StartValue>T#10s</StartValue></Member>
    <Member Name="rSpeedSP" Datatype="Real" Remanence="NonRetain" Accessibility="Public"><AttributeList><BooleanAttribute Name="ExternalAccessible" SystemDefined="true">true</BooleanAttribute><BooleanAttribute Name="ExternalVisible" SystemDefined="true">true</BooleanAttribute><BooleanAttribute Name="ExternalWritable" SystemDefined="true">true</BooleanAttribute></AttributeList><StartValue>3000.0</StartValue></Member>
    <Member Name="iRetry" Datatype="Int" Remanence="NonRetain" Accessibility="Public"><AttributeList><BooleanAttribute Name="ExternalAccessible" SystemDefined="true">true</BooleanAttribute><BooleanAttribute Name="ExternalVisible" SystemDefined="true">true</BooleanAttribute><BooleanAttribute Name="ExternalWritable" SystemDefined="true">true</BooleanAttribute></AttributeList></Member>
  </Section>
  </Sections></Interface>
      <IsOnlyStoredInLoadMemory>false</IsOnlyStoredInLoadMemory>
      <IsRetainMemResEnabled>false</IsRetainMemResEnabled>
      <IsWriteProtectedInAS>false</IsWriteProtectedInAS>
      <MemoryLayout>Optimized</MemoryLayout>
      <MemoryReserve>100</MemoryReserve>
      <Name>DB_Param</Name>
      <Namespace />
      <Number>2</Number>
      <ProgrammingLanguage>DB</ProgrammingLanguage>
    </AttributeList>
    <ObjectList />
  </SW.Blocks.GlobalDB>
</Document>
```

踩坑记录：
- `DBAccessibleFromOPCUA` / `DBAccessibleFromWebserver` **必须带 `ReadOnly="true"` 属性**，否则导入报缺失属性；不要凭印象加 `DBAccessibleFromHmi`（工作文件中没有它）。
- `Interface` 的 `Sections` 用 Interface/v5 命名空间（`http://www.siemens.com/automation/Openness/SW/Interface/v5`）；Time 成员 `StartValue` 写 `T#10s`。
- `scripts/example_demo.py` 生成的 `example_DB_Param.xml` 就是按上面结构产出的，可直接对照。
- `Interface` 的 `Sections` 用 Interface/v5 命名空间（`http://www.siemens.com/automation/Openness/SW/Interface/v5`）。
- 参数 DB 建好后，程序中所有比较限值、TON 的 `PT` 都改成 `DB_Param.xxx`，改参数只需改 DB 无需改程序。
- 若 DB 的成员影响到 HMI 变量（`ControllerTag=DB_Param.rLoadSP`），改 DB 后要重新编译并检查 HMI 编译是否 0 错。

## 5. 实例 DB 的重建

修改 FB 接口（Static 增删成员）后，旧的背景实例 DB 会与接口不一致。Openness 下：

```powershell
# 删除旧实例 DB
$old = $plc.BlockGroup.Blocks | Where-Object { $_.Name -eq 'DB_CCPP' }
if ($old) { $old.Delete() }
# 由 FB 重新生成实例 DB（名称、是否覆盖/保留、编号、FB 名）
$newDb = $plc.BlockGroup.Blocks.CreateInstanceDB('DB_CCPP', $true, 1, 'FB_CCPP')
```

注意：重建后实例 DB 的初始值会重置为 FB/DB 默认值；对依赖保持值的调试场景要重新下载。删除/重建前后都要 `Save()`，并在副本上先验证。

## 6. 监控表（Watch table）与强制表（Force table）

Openness 的 `Entries.Create()` 不可靠（调用即抛 `NonRecoverableException`）；先 `WatchTables.Create(name)` 建空表，再导出（或手写）空 XML，按以下结构填行后整表 `Import(xml, Override)`。

监控表：

```xml
<Document>
  <Engineering version="V18" />
  <SW.WatchAndForceTables.PlcWatchTable ID="0">
    <AttributeList><Name>DemoWatch</Name></AttributeList>
    <ObjectList>
      <SW.WatchAndForceTables.PlcWatchTableEntry ID="1" CompositionName="Entries">
        <AttributeList>
          <Address>rGasPress</Address>
          <DisplayFormat>Float</DisplayFormat>
          <ModifyTrigger>OnceOnlyAtStart</ModifyTrigger>
          <ModifyValue>3.0</ModifyValue>
          <MonitorTrigger>Permanent</MonitorTrigger>
          <Name>rGasPress</Name>
        </AttributeList>
      </SW.WatchAndForceTables.PlcWatchTableEntry>
    </ObjectList>
  </SW.WatchAndForceTables.PlcWatchTable>
</Document>
```

强制表：

```xml
<Document>
  <Engineering version="V18" />
  <SW.WatchAndForceTables.PlcForceTable ID="0">
    <AttributeList><Name>DemoForce</Name></AttributeList>
    <ObjectList>
      <SW.WatchAndForceTables.PlcForceTableEntry ID="1" CompositionName="Entries">
        <AttributeList>
          <Address>S_ESD_NC</Address>
          <DisplayFormat>Bool</DisplayFormat>
          <ForceValue>TRUE</ForceValue>
          <MonitorTrigger>Permanent</MonitorTrigger>
          <Name>S_ESD_NC</Name>
        </AttributeList>
      </SW.WatchAndForceTables.PlcForceTableEntry>
    </ObjectList>
  </SW.WatchAndForceTables.PlcForceTable>
</Document>
```

要点：
- `Address` 可直接写符号名（如 `rGasPress`、`S_ESD_NC`）或绝对地址（`%MD112`、`%I0.2`）；`DisplayFormat` 为 `Bool` / `Float` / `DEC_signed` 等。
- **`ModifyIntention` 属性只读**，不要写进 XML（报只读）；修改意图由 `ModifyValue`/`ModifyTrigger` 是否填写体现。
- 仅做监视的行不要写 `ModifyTrigger`/`ModifyValue`，只保留 `Address/DisplayFormat/MonitorTrigger=Permanent/Name`。
- 导入 API：`$plc.WatchAndForceTableGroup.WatchTables.Import($fileInfo, [Siemens.Engineering.ImportOptions]::Override)`；强制表同理 `ForceTables.Import`（未在导入场景实测，Openness 也没有“创建强制表”的公开 API；推荐在 GUI 里建强制表）。**关键事实**：S7-1200/1500 的 `%I` 输入映像在 PLCSIM 中每周期被刷新，监控表修改值会被覆盖（行尾黄色叹号），要固定输入只能在 GUI 强制表“启用强制”或在程序内做仿真投入模式（见 `simulation-guide.md`）。
- 修改 MD 模拟量（DBD/MD）用监控表有效；`ModifyTrigger=OnceOnlyAtStart` + `MonitorTrigger=Permanent` 可避免把初始值反复写回。

## 7. 标签与程序结构建议

- MCP 适合零散变量：`tia_create_tag` / `tia_delete_tag`；批量变量可在 PS 兜底里用 `plc.TagFolder`/`TagTable.Tags.Create(...)` 循环。
- 生成 PLC 程序前先用常量表集中地址（输入 `%I`、输出 `%Q`、M 位、MD、DB 成员），避免生成器里硬编码地址散落；标签注释写清楚，方便导出核对。
- 程序结构建议：OB1 只做调用；功能逻辑按“联锁/顺控/调节/输出”拆 FB；参数进全局 DB；定时器/边沿用静态变量。这样每次改逻辑只重新导入对应 FB + 重建实例 DB。
- 编译后核对项：`SW.Blocks.CompileUnit` 数量、各网络 `<Powerrail` 计数 = 1、定时器常量（`T#10s` 等）出现次数、被删标签无残留引用、`AO/AI` 地址使用是否引发“硬件不存在”警告。
