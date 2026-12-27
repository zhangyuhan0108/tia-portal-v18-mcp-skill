# tia-portal-v18-mcp-skill

用 MCP 自动化西门子 **TIA Portal V18（博途 V18）** 的开源技能包：包含一个可注册到任意 MCP 客户端的 **TIA Portal V18 MCP 服务**（Openness 工程读写 + S7 在线读写），以及一份沉淀了实战经验的 **WorkBuddy / Claude 风格 Skill**，覆盖 PLC 梯形图生成、HMI 变量表与画面制作、编译回读验证和 PLCSIM 仿真调试。

> 所有 XML 模板与写法都来自真实 TIA Portal V18 工程的导入 / 编译 / 回读验证，不是纸面规范。

## 仓库与克隆

- GitHub：<https://github.com/zhangyuhan0108/tia-portal-v18-mcp-skill>
- Release 附件：`tia-portal-v18.zip`（v0.1.0，可下载后直接作为 Skill 导入）

```bash
git clone https://github.com/zhangyuhan0108/tia-portal-v18-mcp-skill.git
cd tia-portal-v18-mcp-skill
```

## 仓库内容

```
tia-portal-v18-skill/
├── README.md
├── LICENSE
├── tia-portal-v18/                     # Skill 目录（也可打包为 zip 分发）
│   ├── SKILL.md                        # 技能入口：前置检查、标准闭环、要点、故障速查
│   ├── references/
│   │   ├── mcp-reference.md            # MCP 安装/环境变量/25 个工具/S7 地址/排查
│   │   ├── plc-simaticml.md            # LAD FB/OB、全局 DB、监控表/强制表 XML 写法与约束
│   │   ├── hmi-xml.md                  # HMI 变量表、画面对象（按钮/灯/IOField/导航）、保留用户配色
│   │   ├── openness-fallback.md        # PowerShell 直接调 Openness（MCP 未覆盖部分）
│   │   └── simulation-guide.md         # PLCSIM/HMI 仿真、%I 限制、仿真投入模式
│   ├── scripts/
│   │   ├── simatic_lad.py              # SimaticML LAD 生成库（FB/OB、TON、比较、多线圈、OR）
│   │   ├── hmi_screen_gen.py           # HMI 画面 XML 生成库（TextField/Rectangle/Circle/Button/IOField）
│   │   ├── hmi_tags_gen.py             # HMI 变量表 XML 生成库（Bool/Real/DB 成员）
│   │   ├── example_demo.py             # 离线示例生成 + 自检（输出 example_*.xml）
│   │   ├── openness_export.ps1         # 兜底：只读导出全部块 / 画面 / HMI 变量表
│   │   └── openness_hmi_import.ps1     # 兜底：导入 HMI 变量表与画面、编译、保存
│   └── assets/examples/                # example_demo.py 生成的 XML 样例（可直接导入试用）
└── mcp-server/                         # 配套 MCP 服务（TypeScript，Node >= 20）
    ├── src/                            # 25 个 MCP 工具 + mock/openness 双后端 + S7 在线读写
    ├── bridge/TiaOpennessBridge.ps1    # 常驻 PowerShell Openness 桥接（UTF-8 修复）
    ├── bridge/S7NetBridge.ps1          # 可选：S7.Net 在线读写桥接
    └── tests/smoke.test.mjs
```

## 功能范围

**MCP 服务（`mcp-server/`）**

- 项目：打开 / 创建 / 保存 / 关闭 / 导出；硬件树、PLC 软件、程序块、变量表、标签查询
- 程序块：导出 SimaticML XML、导入块（override）、编译（返回状态与诊断）
- 变量：列出 / 新建 / 删除（需显式确认）
- 在线：S7 连接、单点读写、批量读（默认 mock 后端；真机需 S7.Net.dll）
- 两个后端：`mock`（离线演示/测试）与 `openness`（真实 TIA Portal V18）

**技能（`tia-portal-v18/`）**

- 标准闭环：读现状 → 导出参考 → 生成 → 副本验证 → 写入真实项目 → 重新打开回读
- PLC：生成 LAD FB/OB SimaticML（含 TON、比较、DB 成员访问）、参数集中全局 DB、监控表/强制表 XML、重建实例 DB
- HMI：Bool/Real 变量表（`Binary` / `IEEE754Float`、DB 成员符号）、画面对象（按钮 SetBit/ResetBit、指示灯 RangeAppearanceAnimation、IOField 的 ProcessValue→TagConnectionDynamic 绑定、ActivateScreen 多画面导航）
- 仿真：PLCSIM + WinCC Runtime 启动流程、`%I` 在 PLCSIM 改不动的根因与“仿真投入”模式、每步最小可见时长
- 兜底：MCP 未覆盖的 HMI/监控表/强制表/实例 DB 通过 PowerShell Openness 脚本完成

## 快速开始

### 1. 环境要求

- Windows 10/11 x64
- TIA Portal V18（安装时勾选 Openness；默认 DLL 路径 `D:\Program Files\Siemens\Automation\Portal V18\PublicAPI\V18\Siemens.Engineering.dll`，不同盘符请改 `TIA_OPENNESS_DLL`）
- Node.js >= 20
- 可选：S7-PLCSIM V18、WinCC Runtime Advanced（仿真演示用）

### 2. 构建 MCP 服务

```bash
cd mcp-server
npm install
npm test          # 离线 smoke tests（mock 后端，不需要装 TIA）
npm run build     # 生成 dist/index.js
```

### 3. 注册 MCP 服务

在 MCP 客户端（WorkBuddy 为 `~/.workbuddy/mcp.json`，其他客户端格式类似）中加入：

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

注册后在客户端的连接器管理页“信任/启用”该服务。验证：调用 `tia_get_status`，应看到 `backend: "openness"`、`dllAvailable: true`；再 `tia_connect`、`tia_open_project`。

> 无界面模式与桌面 TIA 不能同时打开同一个 `.ap18` 项目。写入前先备份项目目录，并先在项目副本上验证。

### 4. 安装 Skill

- WorkBuddy：将 `tia-portal-v18/` 复制到 `~/.workbuddy/skills/`（用户级）或项目 `.workbuddy/skills/`，或直接导入 `tia-portal-v18.zip`。
- Claude / 其他支持 Skills 的客户端：把 `tia-portal-v18/` 放入对应 skills 目录。
- 作为 Agent 使用：把 `SKILL.md` 全文作为系统提示，并要求代理按 `references/*.md` 按需加载即可。

离线自测生成器（不需要 TIA）：

```bash
cd tia-portal-v18/scripts
python example_demo.py
# 在 ../assets/examples/ 重新生成 5 个示例 XML 并自检
```

## 实战要点（详细见 references）

- **一网络一电源线、一个 O**：多条独立“或”支路不能塞进同一 LAD 网络，必须拆网络；同一电源线上多线圈并联可以。
- **TON 静态成员**必须是 `TONT`（XML 输出 `TON_TIME`），实例在 `LocalVariable`；`PT` 用 `T#10s`。
- **全局 DB** 的 `DBAccessibleFromOPCUA`/`DBAccessibleFromWebserver` 必须带 `ReadOnly="true"`。
- **导出块前先编译**：否则报 `Inconsistent blocks and PLC data types (UDT) cannot be exported`。
- **Real 型 HMI 变量** `Coding=IEEE754Float`、`Length=4`；Bool 用 `Binary`、`Length=1`。
- **IOField 绑定**走 `Property ProcessValue → TagConnectionDynamic → Tag`，不是 `<LinkList><ProcessValue>`。
- **ActivateScreen 参数**必须叫 `Screen name`（链接）和 `Object number`（`System.Int32` 的 0）。
- **用户改过的画面不重生成**：导出当前画面 → 在 XML 上追加/最小修改 → 导入回读。
- **PLCSIM 的 `%I` 监控表改不动**：用程序内 `HMI_Sim` 有效位模式（推荐）或 GUI 强制表；MD 模拟量监控表可改但 `ModifyIntention` 只读。
- **中文路径乱码**：桥接/脚本必须设 `[Console]::InputEncoding/OutputEncoding = UTF8`。

## 验证范围与已知限制

已验证环境：Windows + TIA Portal V18.0 SP1（Openness 无界面模式）+ S7-1200 CPU 1214C DC/DC/DC + TP700 Comfort HMI；`mock` 后端离线单测通过。

- 随包 MCP 服务已修复早期问题：中文路径 UTF-8 编码、`SoftwareContainer` 设备遍历、`tia_list_blocks` 找不到 PLC、`tia_get_block_source` 导出未编译块失败（需先编译，属 TIA 机制）。
- MCP 服务只覆盖 PLC 工程侧；HMI 变量表/画面、监控表/强制表、实例 DB 重建需使用技能里的 Openness 兜底脚本。
- S7 在线读写（`TIA_S7_PROVIDER=s7net`）与强制表 XML 导入未在真实 PLC 上实测，使用前请在测试环境验证并遵守工业现场安全规范。
- HMI 趋势曲线、历史报警归档等需要 WinCC 控件/运行系统功能，不在 Openness 可导入范围内。

## 安全与免责声明

> 下载、克隆、导入或以其他任何方式使用本仓库及其 Release 附件中的内容（含代码、脚本、XML 模板、技能文档与示例），即表示你已阅读、理解并同意以下全部条款；如不同意，请立即停止使用并删除所有相关文件。

### 1. 仅供学习，禁止商用

- 本项目仅用于**个人学习、教学、课程设计与技术研究参考**，不面向生产环境。
- **未经作者书面许可，不得将本项目及其衍生作品用于任何商业目的**，包括但不限于：商业项目交付、付费产品或服务、企业内部生产运行、商业培训或咨询，以及以营利为目的的二次分发。
- 转载、改编或再分发时须保留署名、许可证标识与本免责声明，不得移除、篡改或隐藏。

### 2. 禁止的高风险用途

- 禁止将本项目用于任何可能危及人身安全、公共安全或造成重大财产损失的场景，包括但不限于：真实在役工业装置的无人确认控制、安全仪表系统（SIS）、医疗设备、核设施、航空航天、轨道交通、电网关键设施、危险化工工艺等。
- 禁止用于违反所在国家或地区法律法规、出口管制规定或设备厂商许可协议的任何场景。

### 3. 真实设备操作风险自负

- **对真实 PLC / HMI 的任何写操作（程序下载、参数修改、强制、在线写入、启停设备等）均可能导致设备损坏、生产中断、数据丢失甚至人身伤害。**
- 操作前必须自行完成项目备份，先在项目副本或仿真环境充分验证，并取得设备所有者与现场管理方的明确授权，严格遵守现场安全操作规程。因使用本项目产生的一切后果由使用者自行承担。

### 4. 无担保

- 本项目按“现状（AS IS）”提供，作者不对其准确性、完整性、可靠性、可移植性、适销性或特定用途适用性作任何明示或默示担保，也不保证其不会出错、不侵犯第三方权利或不含缺陷。
- 文档中的参数、网络结构与实测数值仅来自特定软硬件版本下的验证，可能随 TIA Portal / PLCSIM / WinCC 版本、硬件型号与组态差异而变化；请以西门子官方文档和现场实际验证为准。

### 5. 责任限制

- 在适用法律允许的最大范围内，作者及贡献者不对因使用或无法使用本项目而产生的任何直接、间接、附带、特殊、惩罚性或后果性损失承担责任，包括但不限于利润损失、业务中断、数据丢失、设备损坏、停产损失、第三方索赔或人身伤害，即使已被告知此类损失的可能性。
- 你使用本项目所产生的一切风险与责任均由你自行承担。

### 6. 第三方权利与商标

- TIA Portal、SIMATIC、WinCC、S7-PLCSIM 等名称与软件为西门子股份公司（Siemens AG）的商标或产品；本项目与西门子官方无关，未获其认可、赞助或授权。
- 使用本项目需自行合法安装并授权 TIA Portal、PLCSIM、WinCC 等商业软件；本仓库不包含、也不分发任何西门子软件组件或授权文件。
- 若仓库内容（含对公开参考工程的经验总结）涉及第三方权利，请权利人联系作者处理。

### 7. 其他说明

- 本项目是个人学习期间的实践总结，可能存在错误、遗漏或不适用之处；欢迎通过 Issue 交流，但作者不承诺提供技术支持、更新或答疑。
- 作者保留随时修改、暂停或删除本仓库全部或部分内容的权利。
- 本声明不构成法律意见；如本声明与适用法律冲突，以法律规定为准。

## License

[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)（署名-非商业性使用-相同方式共享 4.0 国际），法律文本见 [LICENSE](LICENSE)。

- 允许：学习、复制、分享、改编，须署名并以相同许可发布衍生作品。
- 禁止：任何商业用途（NonCommercial）。
