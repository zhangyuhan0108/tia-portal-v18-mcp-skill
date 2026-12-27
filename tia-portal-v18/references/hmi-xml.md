# HMI 变量表与画面 XML（WinCC Comfort / TIA V18）

以下格式均来自真实项目的 HMI 导出样例，并已验证可导入、可编译、可回读。MCP 目前没有 HMI 工具，需按 `openness-fallback.md` 用 PowerShell 调 Openness 执行 Import/Export/Compile。

## 1. HMI 变量表（`Hmi.Tag.TagTable`）

根结构：`<Document>`（V18）→ `<Hmi.Tag.TagTable ID="0">` → `AttributeList/Name` + `ObjectList` 内多个 `Hmi.Tag.Tag CompositionName="Tags"`。

单个变量的关键字段（`scripts/hmi_tags_gen.py` 可直接生成）：

```xml
<Hmi.Tag.Tag ID="3" CompositionName="Tags">
  <AttributeList>
    <AcquisitionTriggerMode>Visible</AcquisitionTriggerMode>
    <AddressAccessMode>Symbolic</AddressAccessMode>
    <Coding>IEEE754Float</Coding>
    <ConfirmationType>None</ConfirmationType>
    <GmpRelevant>false</GmpRelevant>
    <JobNumber>0</JobNumber>
    <Length>4</Length>
    <LinearScaling>false</LinearScaling>
    <LogicalAddress />
    <MandatoryCommenting>false</MandatoryCommenting>
    <Name>rSpeed</Name>
    <Persistency>false</Persistency>
    <QualityCode>false</QualityCode>
    <ScalingHmiHigh>100</ScalingHmiHigh>
    <ScalingHmiLow>0</ScalingHmiLow>
    <ScalingPlcHigh>10</ScalingPlcHigh>
    <ScalingPlcLow>0</ScalingPlcLow>
    <StartValue />
    <SubstituteValue />
    <SubstituteValueUsage>None</SubstituteValueUsage>
    <Synchronization>false</Synchronization>
    <UpdateMode>ProjectWide</UpdateMode>
    <UseMultiplexing>false</UseMultiplexing>
  </AttributeList>
  <LinkList>
    <AcquisitionCycle TargetID="@OpenLink"><Name>1 s</Name></AcquisitionCycle>
    <Connection TargetID="@OpenLink"><Name>HMI_连接_1</Name></Connection>
    <ControllerTag TargetID="@OpenLink"><Name>rSpeed</Name></ControllerTag>
    <DataType TargetID="@OpenLink"><Name>Real</Name></DataType>
    <HmiDataType TargetID="@OpenLink"><Name>Real</Name></HmiDataType>
  </LinkList>
  <ObjectList>
    <MultilingualText ID="…" CompositionName="Comment">…</MultilingualText>
    <MultilingualText ID="…" CompositionName="DisplayName">…</MultilingualText>
    <MultilingualText ID="…" CompositionName="TagValue">…</MultilingualText>
  </ObjectList>
</Hmi.Tag.Tag>
```

规则与踩坑：
- **Bool**：`Coding=Binary`、`Length=1`、`DataType/HmiDataType=Bool`。
- **Real**：`Coding=IEEE754Float`、`Length=4`、`DataType/HmiDataType=Real`。写成 `Coding=Binary` 会报 `Coding is not possible for used data type`；`HmiDataType` 没有 `Float` 这个名字（写 Float 不合法）。
- `Connection` 的名字必须是工程里已存在的 HMI 集成连接（常见为 `HMI_连接_1`）。Openness **没有公开 API 创建 HMI 连接**（`HmiTarget.Connections` 在 V18 枚举为空，集成连接也不可导出），先导出真实变量表确认名字。
- `ControllerTag` 可写 PLC 符号（`rSpeed`、`HMI_Start`），也可写 DB 成员（`DB_Param.rLoadSP`），对应 PLC 标签的符号地址；写错不会导致导入失败，但编译/运行时连接不上。
- `MultilingualText` 三个子对象 `Comment/DisplayName/TagValue` 都用空结构即可；ID 必须全文件唯一。
- 导入整表覆盖：`$hmi.TagFolder.TagTables.Import($fileInfo, [Siemens.Engineering.ImportOptions]::Override)`，返回导入后的 TagTable 集合。整张表会被 XML 内容替换，不要用它改单个变量（会丢其它变量）。
- 导入报错后 `HmiTarget` 会“中毒”（后续调用空引用）；下一次操作重新从 `$proj.Devices` 取新的 `$hmi`。

## 2. HMI 画面（`Hmi.Screen.Screen`）

### 2.1 骨架

```xml
<?xml version="1.0" encoding="utf-8"?>
<Document>
  <Engineering version="V18" />
  <DocumentInfo>…InstalledProducts（可省略或不省略均可）…</DocumentInfo>
  <Hmi.Screen.Screen ID="0">
    <AttributeList>
      <ActiveLayer>0</ActiveLayer>
      <BackColor>24, 28, 40</BackColor>
      <GridColor>24, 28, 40</GridColor>
      <Height>480</Height>
      <Name>CCPP主画面</Name>
      <Number>2</Number>
      <Visible>true</Visible>
      <Width>800</Width>
    </AttributeList>
    <LinkList>
      <Template TargetID="@OpenLink"><Name>模板_1</Name></Template>
    </LinkList>
    <ObjectList>
      <!-- HelpText 可选，建议保留 -->
      <Hmi.Screen.ScreenLayer ID="…" CompositionName="Layers">
        <AttributeList><Index>0</Index><Name /><VisibleES>true</VisibleES></AttributeList>
        <ObjectList>
          <!-- 画面对象放这里，CompositionName 都用 ScreenItems -->
        </ObjectList>
      </Hmi.Screen.ScreenLayer>
    </ObjectList>
  </Hmi.Screen.Screen>
</Document>
```

- **`Number` 必须与项目已有画面不重复**（默认已有 `根画面` Number=1，新画面用 2、3…）。
- `Template` 名必须用工程里真实模板名（导出任意现有画面即可看到）。
- 坐标单位像素（TP700 Comfort 800×480）。`scripts/hmi_screen_gen.py` 已封装骨架与配色。

### 2.2 对象：TextField（文本）

```xml
<Hmi.Screen.TextField ID="…" CompositionName="ScreenItems">
  <AttributeList>
    <BackColor>0, 0, 0</BackColor><BackFillStyle>Transparent</BackFillStyle>
    <BorderBackColor>101, 103, 115</BorderBackColor><BorderColor>71, 73, 87</BorderColor><BorderWidth>0</BorderWidth>
    <BottomMargin>2</BottomMargin><CornerRadius>3</CornerRadius><EdgeStyle>Double</EdgeStyle>
    <FitToLargest>true</FitToLargest><Flashing>None</Flashing>
    <ForeColor>225, 230, 240</ForeColor>
    <Height>34</Height><HorizontalAlignment>Left</HorizontalAlignment><Left>14</Left><LeftMargin>3</LeftMargin>
    <ObjectName>标题_主标题</ObjectName><RightMargin>2</RightMargin><TabIndex>-1</TabIndex>
    <TextOrientation>Horizontal</TextOrientation><Top>5</Top><TopMargin>2</TopMargin>
    <UseDesignColorSchema>false</UseDesignColorSchema><VerticalAlignment>Middle</VerticalAlignment><Width>560</Width>
  </AttributeList>
  <ObjectList>
    <Hmi.Globalization.MultiLingualFont …CompositionName="Font">
      <ObjectList><Hmi.Globalization.FontItem …CompositionName="Items"><AttributeList>
        <Culture>zh-CN</Culture><FontFamily>宋体</FontFamily><FontSize>18</FontSize><FontStyle>Bold</FontStyle>
      </AttributeList></Hmi.Globalization.FontItem></ObjectList>
    </Hmi.Globalization.MultiLingualFont>
    <MultilingualText …CompositionName="Text"><ObjectList><MultilingualTextItem …CompositionName="Items"><AttributeList>
      <Culture>zh-CN</Culture><Text><body><p>文字内容</p></body></Text>
    </AttributeList></MultilingualTextItem></ObjectList></MultilingualText>
  </ObjectList>
</Hmi.Screen.TextField>
```

### 2.3 对象：Rectangle（面板/底条）

精简属性即可（不要加 `BorderBackColor`、`Visible` 等被拒属性）：

```xml
<Hmi.Screen.Rectangle ID="…" CompositionName="ScreenItems">
  <AttributeList>
    <BackColor>36, 43, 58</BackColor><BackFillStyle>Solid</BackFillStyle>
    <BorderColor>72, 84, 108</BorderColor><BorderWidth>1</BorderWidth>
    <EdgeStyle>Solid</EdgeStyle><Flashing>None</Flashing>
    <Height>222</Height><Left>8</Left><Top>48</Top><Width>180</Width>
    <ObjectName>面板_操作控制</ObjectName>
  </AttributeList>
</Hmi.Screen.Rectangle>
```

### 2.4 对象：Circle（Bool 指示灯，绑定 HMI/PLC Bool 变量）

Circle 属性里只有外观（`BackColor` 为关灯色、`BorderColor`、`Radius`、`Width/Height` 等），动态用 `ObjectList` 内 `RangeAppearanceAnimation`：

```xml
<Hmi.Dynamic.RangeAppearanceAnimation ID="…" CompositionName="Animations">
  <AttributeList><Name>RangeAppearanceAnimation</Name></AttributeList>
  <ObjectList>
    <Hmi.Dynamic.TagElementTrigger ID="…" CompositionName="RangeTag">
      <LinkList><Tag TargetID="@OpenLink"><Name>AL_ESD</Name></Tag></LinkList>
    </Hmi.Dynamic.TagElementTrigger>
    <Hmi.Dynamic.Range ID="…" CompositionName="RangeValues">
      <AttributeList>
        <BackColor>98, 106, 120</BackColor><FlashingType>No</FlashingType>
        <ForeColor>24, 28, 38</ForeColor><LowerLimit>0</LowerLimit><UpperLimit>0</UpperLimit>
      </AttributeList>
    </Hmi.Dynamic.Range>
    <Hmi.Dynamic.Range ID="…" CompositionName="RangeValues">
      <AttributeList>
        <BackColor>232, 55, 45</BackColor><FlashingType>No</FlashingType>
        <ForeColor>24, 28, 38</ForeColor><LowerLimit>1</LowerLimit><UpperLimit>1</UpperLimit>
      </AttributeList>
    </Hmi.Dynamic.Range>
  </ObjectList>
</Hmi.Dynamic.RangeAppearanceAnimation>
```

- `Tag` 名对应 HMI 变量表里的变量名（Bool）。
- 两个 `Range`：0 显示关灯色，1 显示亮灯色；可改成位/整数多段。

### 2.5 对象：Button（按钮 / 导航）

按钮属性较多，沿用 `scripts/hmi_screen_gen.py` 的 `button()` 属性集（已导入验证）。关键在 `ObjectList` 内：

- **事件**：每个事件一个 `Hmi.Event.Event CompositionName="Events"`，`Name` 为 `Press`/`Release`（或 `Click`），内含 `Hmi.Event.FunctionListEventHandler → FunctionListEntry`。系统函数名 `SetBit` / `ResetBit` / `SetTag` / `SetBitWhileKeyPressed` / `ActivateScreen`。

按下置位、松开复位（本项目 5 个按钮用的写法）：

```xml
<Hmi.Event.Event ID="…" CompositionName="Events">
  <AttributeList><Name>Press</Name></AttributeList>
  <ObjectList><Hmi.Event.FunctionListEventHandler ID="…" CompositionName="EventHandler"><ObjectList>
    <Hmi.Event.FunctionListEntry ID="…" CompositionName="FunctionListEntries">
      <AttributeList><Name>SetBit</Name><Type>SystemFunction</Type></AttributeList>
      <ObjectList>
        <Hmi.Event.FunctionListEntryParameter ID="…" CompositionName="Parameters">
          <AttributeList><Name>Tag</Name></AttributeList>
          <LinkList><Value TargetID="@OpenLink"><Name>HMI_Start</Name></Value></LinkList>
        </Hmi.Event.FunctionListEntryParameter>
      </ObjectList>
    </Hmi.Event.FunctionListEntry>
  </ObjectList></Hmi.Event.FunctionListEventHandler></ObjectList>
</Hmi.Event.Event>
```

`Release` 事件把 `SetBit` 换成 `ResetBit`，标签相同即可。

**画面跳转 `ActivateScreen`**（参考项目验证可用；此前多次尝试失败就是因为参数名/类型不对）：

```xml
<Hmi.Event.FunctionListEntry ID="…" CompositionName="FunctionListEntries">
  <AttributeList><Name>ActivateScreen</Name><Type>SystemFunction</Type></AttributeList>
  <ObjectList>
    <Hmi.Event.FunctionListEntryParameter ID="…" CompositionName="Parameters">
      <AttributeList><Name>Screen name</Name></AttributeList>
      <LinkList><Value TargetID="@OpenLink"><Name>参数设定</Name></Value></LinkList>
    </Hmi.Event.FunctionListEntryParameter>
    <Hmi.Event.FunctionListEntryParameter ID="…" CompositionName="Parameters">
      <AttributeList>
        <Name>Object number</Name>
        <Value Type="System.Int32">0</Value>
      </AttributeList>
    </Hmi.Event.FunctionListEntryParameter>
  </ObjectList>
</Hmi.Event.FunctionListEntry>
```

目标画面名必须与目标 Screen 的 `AttributeList/Name` 完全一致；`scripts/hmi_screen_gen.py` 的 `button(..., events=[('Press','ActivateScreen','画面名')])` 已封装。

参考项目里还见到 `SetBitWhileKeyPressed`（参数 `Tag` + `Bit`，`<Value Type="System.Int32">0</Value>`），按住置位、松开自动复位，可减少一个 Release 事件。

### 2.6 对象：IOField（数值显示 / 可写输入）

**正确绑定方式**（关键突破，之前用 `<LinkList><ProcessValue>` 被拒）：

```xml
<Hmi.Screen.IOField ID="…" CompositionName="ScreenItems">
  <AttributeList>
    …同 hmi_screen_gen.iofield() 的属性集：BackColor/BorderColor/FormatPattern/Unit/Mode/HorizontalAlignment 等…
    <Mode>Output</Mode>       <!-- 可写输入用 InOutput -->
    <FormatPattern>999.9</FormatPattern>
    <ObjectName>数值_rSpeed</ObjectName>
  </AttributeList>
  <ObjectList>
    <Hmi.Globalization.MultiLingualFont …Font>…</Hmi.Globalization.MultiLingualFont>
    <MultilingualText …CompositionName="HelpText">…</MultilingualText>
    <Hmi.Screen.Property ID="…" CompositionName="Properties">
      <AttributeList><Name>ProcessValue</Name></AttributeList>
      <ObjectList>
        <Hmi.Dynamic.TagConnectionDynamic ID="…" CompositionName="Dynamic">
          <AttributeList><Indirect>false</Indirect></AttributeList>
          <LinkList><Tag TargetID="@OpenLink"><Name>rSpeed</Name></Tag></LinkList>
        </Hmi.Dynamic.TagConnectionDynamic>
      </ObjectList>
    </Hmi.Screen.Property>
  </ObjectList>
</Hmi.Screen.IOField>
```

- `Tag` 名对应 HMI 变量表变量（如 Real 型 `rSpeed`）。
- `Mode=InOutput` 时可写回 PLC 变量（参考项目中用于写 DB 设定值，本项目参数设定页 6 个可变设定框用 InOutput，运行值用 Output）。
- 格式串示例：`9999`（整数 4 位）、`999.9`、`999.99`、`99999`；`Unit` 可填 `rpm`、`MPa` 等或留空。
- 被拒的尝试：在 IOField 里写 `<LinkList><Tag>`/`<ProcessValue>`、子对象 `TagTrigger`/`TagElementTrigger`/`Value` 等属性，均报 `not supported`。**只认 `ProcessValue` Property 这一种写法**。

### 2.7 对象：Switch（自锁开关，参考项目样例）

开关属性 `Mode=Switch`、`OnValue=1`、`CaptionText`，动态同样走 `Property ProcessValue → TagConnectionDynamic → Tag` 绑定 Bool 变量。用于在 HMI 上模拟现场拨动开关，比按钮更直观（参考项目用它模拟现场输入）。本项目未实际导入过 Switch，照参考样例使用时先在小副本验证。

## 3. 导入 / 导出 / 编译（PowerShell 兜底）

脚本：`scripts/openness_hmi_import.ps1`（导入 HMI 变量表 + 画面 + 编译 + 保存）与 `scripts/openness_export.ps1`（导出全部块 + HMI 变量表 + 画面）。

```powershell
# 导出当前工程的画面 / HMI 变量表作为模板
powershell -File scripts\openness_export.ps1 -ProjectPath C:\path\项目.ap18 -OutDir C:\tmp\export

# 导入（先删输出目录里的同名旧文件；覆盖同编号画面）
powershell -File scripts\openness_hmi_import.ps1 -ProjectPath C:\path\项目.ap18 `
  -HmiTagsXml C:\tmp\new_tags.xml -ScreenXmls C:\tmp\screen_02_main.xml -DoCompile -DoSave
```

Openness 核心调用：

```powershell
$hmi = ... # 遍历 $proj.Devices 找到 SoftwareContainer.Software -is [Siemens.Engineering.Hmi.HmiTarget]
$hmi.TagFolder.TagTables.Import($fileInfo, [Siemens.Engineering.ImportOptions]::Override)
$hmi.ScreenFolder.Screens.Import($fileInfo, [Siemens.Engineering.ImportOptions]::Override)
# 导出（目标文件必须不存在；已存在会报错）
$screen.Export($fileInfo, [Siemens.Engineering.ExportOptions]::WithDefaults)
# 编译 HMI
$svc = ... # $hmi 反射 GetService<ICompilable>()
$r = $svc.Compile(); $r.State; @($r.Messages) | % { "$($_.Severity): $($_.MessageText)" }
```

- 失败后重新获取 `HmiTarget`（句柄中毒）；不要在同一个 `$hmi` 上连续试错。
- HMI 编译状态为 `Success` 且 errors=0 才算过；`Warnings` 逐条看是否与本次修改相关（例如引用了不存在的变量）。
- 屏幕导入只按 XML 内容整屏替换（同一个 Name/Number 覆盖）；不会自动删除旧画面。

## 4. 保留用户已有配色/修改：只做最小追加

用户可能自己在博途里改过字体/颜色/布局。**不要用生成器整屏重新生成覆盖它**。正确做法：

1. 先用 `openness_export.ps1` 导出当前屏幕，保留其原始 XML（含用户的 `ForeColor`、`BackColor`、面板颜色）。
2. 在 `<Hmi.Screen.ScreenLayer …><ObjectList>` 末尾（`</ObjectList>` 之前）追加新对象 XML（例如底部导航按钮）；所有新对象 ID 用新的十六进制且不与原 ID 冲突（原文件最大 ID +1 起递增）。
3. 原对象一个字节都不改，新对象位置避开原有内容（例如先检查原对象最大 `Top+Height`，把导航条放在 y=457 高 20 的区域）。
4. 重新导入并回读核对：原对象颜色分布（ForeColor Counter）未变、对象总数 = 原数 + 新增数、导航事件绑定齐全、HMI 编译 0 错。

本项目就是这么在用户改色的主画面底部加 3 个导航按钮的（125→128 个对象，全部原配色保持不变）。
