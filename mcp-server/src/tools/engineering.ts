import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { TiaBackend } from '../types.js';
import {
  plcSoftwarePath,
  projectPath,
  READ_ONLY,
  resolveProjectPath,
  resolveSwPath,
  run,
  WRITE,
} from './helpers.js';

export function registerEngineeringTools(server: McpServer, backend: TiaBackend): void {
  server.registerTool(
    'tia_get_status',
    {
      title: '获取博途连接器状态',
      description: '查看后端模式(mock/openness)、TIA Portal V18 连接状态、Openness DLL 可用性、已打开项目与 S7 连接状态。',
      annotations: READ_ONLY,
    },
    () => run(() => backend.getStatus())
  );

  server.registerTool(
    'tia_connect',
    {
      title: '连接或启动 TIA Portal',
      description: '通过 TIA Portal Openness 连接已运行的 V18 实例或以指定模式启动新实例；mock 后端仅切换内存状态。',
      inputSchema: {
        uiMode: z
          .enum(['WithUserInterface', 'WithoutUserInterface'])
          .optional()
          .describe('WithUserInterface 显示博途窗口；WithoutUserInterface 无界面自动化（默认）'),
      },
      annotations: WRITE,
    },
    ({ uiMode }) => run(() => backend.connectTia(uiMode))
  );

  server.registerTool(
    'tia_disconnect',
    {
      title: '断开 TIA Portal',
      description: '释放 Project 与 TiaPortal COM 句柄，避免锁定 .ap18 项目文件。',
      annotations: WRITE,
    },
    () => run(() => backend.disconnectTia())
  );

  server.registerTool(
    'tia_list_projects',
    {
      title: '列出已打开项目',
      description: '列出 TIA Portal 中当前已打开的项目。',
      annotations: READ_ONLY,
    },
    () => run(() => backend.listProjects())
  );

  server.registerTool(
    'tia_open_project',
    {
      title: '打开博途项目',
      description: '打开指定路径的 .ap18 项目；upgrade=true 时使用 OpenWithUpgrade 升级旧版本项目。',
      inputSchema: {
        path: z.string().min(1).describe('项目文件完整路径，例如 C:\\Projects\\Line1\\Line1.ap18'),
        upgrade: z.boolean().optional().describe('是否允许升级旧版本项目（默认 false）'),
      },
      annotations: WRITE,
    },
    ({ path: filePath, upgrade }) => run(() => backend.openProject(filePath, upgrade))
  );

  server.registerTool(
    'tia_create_project',
    {
      title: '创建博途项目',
      description: '在指定目录下创建新的 TIA Portal V18 项目。',
      inputSchema: {
        directory: z.string().min(1).describe('项目所在目录（绝对路径）'),
        name: z.string().min(1).describe('项目名称，不含扩展名'),
      },
      annotations: WRITE,
    },
    ({ directory, name }) => run(() => backend.createProject(directory, name))
  );

  server.registerTool(
    'tia_save_project',
    {
      title: '保存项目',
      description: '保存当前打开的博途项目到磁盘。',
      inputSchema: { path: projectPath },
      annotations: WRITE,
    },
    ({ path: filePath }) => run(() => backend.saveProject(filePath))
  );

  server.registerTool(
    'tia_close_project',
    {
      title: '关闭项目',
      description: '关闭并释放指定项目句柄。',
      inputSchema: { path: projectPath },
      annotations: WRITE,
    },
    ({ path: filePath }) => run(() => backend.closeProject(filePath))
  );

  server.registerTool(
    'tia_get_hardware_tree',
    {
      title: '读取硬件组态树',
      description: '递归读取项目中的设备、CPU、IO 模块、子模块及其订货号。',
      inputSchema: { projectPath },
      annotations: READ_ONLY,
    },
    ({ projectPath: p }) => run(() => backend.getHardwareTree(p))
  );

  server.registerTool(
    'tia_list_plc_software',
    {
      title: '列出 PLC 软件容器',
      description: '列出各 CPU 下的 PlcSoftware（程序块、变量表所在容器）。',
      inputSchema: { projectPath },
      annotations: READ_ONLY,
    },
    ({ projectPath: p }) => run(() => backend.listPlcSoftware(p))
  );

  server.registerTool(
    'tia_list_blocks',
    {
      title: '列出 PLC 程序块',
      description: '列出 OB/FB/FC/DB/UDT 程序块，可选按块类型筛选。',
      inputSchema: {
        projectPath,
        plcSoftwarePath,
        type: z.enum(['OB', 'FB', 'FC', 'DB', 'UDT']).optional().describe('按块类型过滤'),
      },
      annotations: READ_ONLY,
    },
    async ({ projectPath: p, plcSoftwarePath: sw, type }) => {
      const blocks = await backend.listBlocks(p, sw);
      return run(() => (type ? blocks.filter((b) => b.type === type) : blocks));
    }
  );

  server.registerTool(
    'tia_get_block_source',
    {
      title: '导出程序块源码',
      description: '将指定程序块导出为 SimaticML XML（真机通过 Openness Export，mock 返回示例 XML）。',
      inputSchema: {
        blockPath: z.string().min(1).describe('程序块路径或名称，例如 "Main" 或 "DemoLine/PLC_1/Software/Blocks/OB1 [Main]"'),
        projectPath,
        format: z.enum(['xml', 'scl']).optional().describe('输出格式，默认 xml；scl 为 mock 占位文本'),
      },
      annotations: READ_ONLY,
    },
    ({ blockPath, projectPath: p, format }) =>
      run(async () => backend.getBlockSource(await resolveProjectPath(backend, p), blockPath, format))
  );

  server.registerTool(
    'tia_import_block',
    {
      title: '导入程序块 XML',
      description: '将 SimaticML XML 导入 PlcSoftware 的 BlockGroup，options=override 时覆盖同名块。',
      inputSchema: {
        plcSoftwarePath: z.string().optional().describe('PlcSoftware 路径，省略时自动选择第一个'),
        xmlContent: z.string().min(1).describe('SimaticML XML 内容'),
        projectPath,
        options: z.enum(['none', 'override']).optional().describe('导入冲突策略，默认 override'),
      },
      annotations: WRITE,
    },
    ({ plcSoftwarePath: sw, xmlContent, projectPath: p, options }) =>
      run(async () => {
        const resolved = await resolveSwPath(backend, p, sw);
        return backend.importBlock(resolved.project, resolved.software, xmlContent, options);
      })
  );

  server.registerTool(
    'tia_list_tag_tables',
    {
      title: '列出变量表',
      description: '列出 PLC 变量表及每个表的变量数量。',
      inputSchema: { projectPath, plcSoftwarePath },
      annotations: READ_ONLY,
    },
    ({ projectPath: p, plcSoftwarePath: sw }) => run(() => backend.listTagTables(p, sw))
  );

  server.registerTool(
    'tia_list_tags',
    {
      title: '列出 PLC 变量',
      description: '列出变量名称、数据类型、地址与注释，支持按变量表或关键字筛选。',
      inputSchema: {
        projectPath,
        plcSoftwarePath,
        tagTableName: z.string().optional().describe('仅列出指定变量表'),
        filter: z.string().optional().describe('按变量名或地址子串过滤（不区分大小写）'),
      },
      annotations: READ_ONLY,
    },
    async ({ projectPath: p, plcSoftwarePath: sw, tagTableName, filter }) => {
      const tags = await backend.listTags(p, sw, tagTableName);
      const needle = filter?.toLowerCase();
      return run(() =>
        needle ? tags.filter((t) => t.name.toLowerCase().includes(needle) || t.address.toLowerCase().includes(needle)) : tags
      );
    }
  );

  server.registerTool(
    'tia_create_tag',
    {
      title: '创建 PLC 变量',
      description: '在指定变量表中创建新变量（名称、数据类型、地址）。',
      inputSchema: {
        tagTableName: z.string().min(1).describe('目标变量表名称，例如 "Default tag table"'),
        name: z.string().min(1).describe('变量名称'),
        dataType: z.string().min(1).describe('数据类型，例如 Bool, Int, Real, String'),
        address: z.string().min(1).describe('绝对地址，例如 I0.0, MW10, DB1.DBD0'),
        comment: z.string().optional().describe('变量注释'),
        projectPath,
        plcSoftwarePath,
      },
      annotations: WRITE,
    },
    ({ tagTableName, name, dataType, address, comment, projectPath: p, plcSoftwarePath: sw }) =>
      run(async () => {
        const resolved = await resolveSwPath(backend, p, sw);
        return backend.createTag(resolved.project, resolved.software, tagTableName, {
          name,
          dataType,
          address,
          comment,
        });
      })
  );

  server.registerTool(
    'tia_delete_tag',
    {
      title: '删除 PLC 变量',
      description: '从变量表删除指定变量。需要 confirm=true 显式确认。',
      inputSchema: {
        tagTableName: z.string().min(1).describe('变量表名称'),
        tagName: z.string().min(1).describe('待删除变量名'),
        confirm: z.literal(true).describe('必须显式传入 true 以确认删除'),
        projectPath,
        plcSoftwarePath,
      },
      annotations: WRITE,
    },
    ({ tagTableName, tagName, projectPath: p, plcSoftwarePath: sw }) =>
      run(async () => {
        const resolved = await resolveSwPath(backend, p, sw);
        return backend.deleteTag(resolved.project, resolved.software, tagTableName, tagName);
      })
  );

  server.registerTool(
    'tia_compile',
    {
      title: '编译 PLC 程序',
      description: '编译项目或指定 PlcSoftware，返回编译是否成功及诊断消息列表。',
      inputSchema: {
        projectPath,
        targetPath: z.string().optional().describe('编译目标 PlcSoftware 路径；省略时编译整个项目'),
      },
      annotations: WRITE,
    },
    ({ projectPath: p, targetPath }) => run(() => backend.compile(p, targetPath))
  );

  server.registerTool(
    'tia_export_project',
    {
      title: '导出项目与程序块 XML',
      description: '将项目结构与程序块导出为 XML 文件到指定目录，返回主导出文件路径与字节数。',
      inputSchema: {
        outputDirectory: z.string().min(1).describe('导出目录（绝对路径或相对于 MCP 服务工作目录）'),
        projectPath,
      },
      annotations: WRITE,
    },
    ({ outputDirectory, projectPath: p }) =>
      run(() => backend.exportProject(p ?? '', path.resolve(outputDirectory)))
  );
}
