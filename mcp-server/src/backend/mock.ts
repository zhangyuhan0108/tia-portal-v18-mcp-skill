import fs from 'node:fs/promises';
import path from 'node:path';
import { config, log } from '../config.js';
import { parseAddress } from '../s7-address.js';
import type {
  BlockInfo,
  BlockSource,
  BlockType,
  CompileResult,
  DeviceNode,
  PlcConnectionInfo,
  PlcSoftwareInfo,
  ProjectSummary,
  S7Area,
  S7ConnectInput,
  S7Provider,
  TagCreateInput,
  TagInfo,
  TagTableInfo,
  TiaBackend,
  TiaStatus,
  UiMode,
} from '../types.js';

interface MockTag extends TagInfo {}
interface MockBlock extends BlockInfo {
  content: string;
}
interface MockTagTable {
  name: string;
  path: string;
  tags: MockTag[];
}
interface MockPlcSoftware {
  name: string;
  deviceName: string;
  path: string;
  blocks: MockBlock[];
  tagTables: MockTagTable[];
}
interface MockProject {
  name: string;
  path: string;
  directory: string;
  dirty: boolean;
  devices: DeviceNode[];
  plcSoftware: MockPlcSoftware[];
  memory: Map<string, Uint8Array>;
}
interface MockSnapshot {
  name: string;
  path: string;
  devices: DeviceNode[];
  plcSoftware: MockPlcSoftware[];
  memory: Record<string, number[]>;
}

function makeMemory(area: string, size: number): Uint8Array {
  const mem = new Uint8Array(size);
  if (area === 'DB1') {
    new DataView(mem.buffer).setFloat32(0, 42.5, false); // DB1.DBD0
    new DataView(mem.buffer).setInt16(4, 100, false); // DB1.DBW4
    mem[6] = 0x01; // DB1.DBX6.0
    mem[7] = 0x07; // DB1.DBB7
    const label = Buffer.from('TIA-V18', 'utf8');
    mem[10] = 80;
    mem[11] = label.length;
    label.copy(mem, 12); // DB1.DBB10 (S7 String)
  }
  if (area === 'M') {
    new DataView(mem.buffer).setInt32(0, 1234, false); // MD0
  }
  return mem;
}

function xmlForBlock(block: Pick<BlockInfo, 'name' | 'type' | 'number' | 'language'>): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<Document>
  <Engineering version="V18" />
  <SW.Blocks.Program ID="0" Name="${block.name}">
    <AttributeList>
      <BlockType>${block.type}</BlockType>
      <Number>${block.number ?? 0}</Number>
      <ProgrammingLanguage>${block.language ?? 'SCL'}</ProgrammingLanguage>
    </AttributeList>
  </SW.Blocks.Program>
</Document>
`;
}

function buildDemoProject(name: string, filePath: string): MockProject {
  const directory = path.dirname(filePath);
  const devices: DeviceNode[] = [
    {
      name: 'PLC_1 [CPU 1515-2 PN]',
      type: 'SIMATIC S7-1500 CPU',
      typeIdentifier: 'CPU 1515-2 PN',
      orderNumber: '6ES7515-2AM01-0AB0',
      path: `${name}/PLC_1`,
      children: [
        {
          name: 'CPU 1515-2 PN',
          type: 'CPU',
          orderNumber: '6ES7515-2AM01-0AB0',
          path: `${name}/PLC_1/CPU 1515-2 PN`,
          children: [],
        },
        {
          name: 'PROFINET interface_1',
          type: 'PROFINET Interface',
          path: `${name}/PLC_1/PROFINET interface_1`,
          children: [],
        },
        {
          name: 'DI 32x24VDC HF_1',
          type: 'DI Module',
          orderNumber: '6ES7521-1BL00-0AB0',
          path: `${name}/PLC_1/DI 32x24VDC HF_1`,
          children: [],
        },
        {
          name: 'DQ 32x24VDC/0.5A HF_1',
          type: 'DQ Module',
          orderNumber: '6ES7522-1BL01-0AB0',
          path: `${name}/PLC_1/DQ 32x24VDC/0.5A HF_1`,
          children: [],
        },
      ],
    },
    {
      name: 'HMI_1 [TP1200 Comfort]',
      type: 'SIMATIC HMI Panel',
      orderNumber: '6AV2123-2MB03-0AX0',
      path: `${name}/HMI_1`,
      children: [],
    },
  ];

  const swPath = `${name}/PLC_1/Software`;
  const blockDefs: Array<[string, number, BlockType, string]> = [
    ['Main', 1, 'OB', 'STL'],
    ['Startup', 100, 'OB', 'STL'],
    ['MotorCtrl', 1, 'FB', 'SCL'],
    ['ScaleRaw', 1, 'FC', 'SCL'],
    ['ProcessData', 1, 'DB', 'DB'],
    ['HmiBuffer', 2, 'DB', 'DB'],
  ];
  const blocks: MockBlock[] = blockDefs.map(([blockName, number, type, language]) => ({
    name: blockName,
    number,
    type,
    language,
    path: `${swPath}/Blocks/${type}${number} [${blockName}]`,
    plcSoftwarePath: swPath,
    content: xmlForBlock({ name: blockName, number, type, language }),
  }));

  const tagTables: MockTagTable[] = [
    {
      name: 'Default tag table',
      path: `${swPath}/Tags/Default tag table`,
      tags: [
        { name: 'StartCmd', dataType: 'Bool', address: 'I0.0', comment: 'Start push button', path: `${swPath}/Tags/Default tag table/StartCmd`, tagTable: 'Default tag table' },
        { name: 'StopCmd', dataType: 'Bool', address: 'I0.1', comment: 'Stop push button', path: `${swPath}/Tags/Default tag table/StopCmd`, tagTable: 'Default tag table' },
        { name: 'MotorRun', dataType: 'Bool', address: 'Q0.0', comment: 'Motor contactor', path: `${swPath}/Tags/Default tag table/MotorRun`, tagTable: 'Default tag table' },
        { name: 'AutoMode', dataType: 'Bool', address: 'M0.0', comment: 'Auto mode latch', path: `${swPath}/Tags/Default tag table/AutoMode`, tagTable: 'Default tag table' },
        { name: 'CycleCounter', dataType: 'Int', address: 'MW2', comment: 'Cycle counter', path: `${swPath}/Tags/Default tag table/CycleCounter`, tagTable: 'Default tag table' },
      ],
    },
    {
      name: 'Process tags',
      path: `${swPath}/Tags/Process tags`,
      tags: [
        { name: 'Setpoint', dataType: 'Real', address: 'DB1.DBD0', comment: 'Speed setpoint (rpm)', path: `${swPath}/Tags/Process tags/Setpoint`, tagTable: 'Process tags' },
        { name: 'SpeedActual', dataType: 'Int', address: 'DB1.DBW4', comment: 'Actual speed', path: `${swPath}/Tags/Process tags/SpeedActual`, tagTable: 'Process tags' },
        { name: 'Enable', dataType: 'Bool', address: 'DB1.DBX6.0', comment: 'Drive enable', path: `${swPath}/Tags/Process tags/Enable`, tagTable: 'Process tags' },
        { name: 'BatchName', dataType: 'String', address: 'DB1.DBB10', comment: 'Batch identifier', path: `${swPath}/Tags/Process tags/BatchName`, tagTable: 'Process tags' },
      ],
    },
  ];

  const memory = new Map<string, Uint8Array>();
  for (const area of ['I', 'Q', 'M']) memory.set(area, makeMemory(area, 64));
  memory.set('DB1', makeMemory('DB1', 256));
  memory.set('DB2', makeMemory('DB2', 128));

  return {
    name,
    path: filePath,
    directory,
    dirty: false,
    devices,
    plcSoftware: [{ name: `${name}/PLC_1/Software`, deviceName: 'PLC_1', path: swPath, blocks, tagTables }],
    memory,
  };
}

export class MockBackend implements TiaBackend {
  readonly mode = 'mock' as const;
  readonly s7Provider: S7Provider = 'mock';

  private tiaConnected = false;
  private uiMode: UiMode | null = null;
  private projects = new Map<string, MockProject>();
  private s7Info: PlcConnectionInfo = {
    connected: false,
    provider: 'mock',
    ip: '127.0.0.1',
    rack: 0,
    slot: 1,
    port: 102,
    cpuType: 'S71500',
    endpoint: '',
  };

  constructor() {
    const demoPath = path.join(process.cwd(), 'DemoLine.ap18');
    this.projects.set(demoPath, buildDemoProject('DemoLine', demoPath));
  }

  async getStatus(): Promise<TiaStatus> {
    return {
      backend: 'mock',
      portalVersion: config.portalVersion,
      openness: {
        connected: this.tiaConnected,
        uiMode: this.uiMode,
        dllPath: config.opennessDll,
        dllAvailable: await fileExists(config.opennessDll),
      },
      projects: this.summaries(),
      s7: {
        connected: this.s7Info.connected,
        provider: 'mock',
        endpoint: this.s7Info.connected ? this.s7Info.endpoint : null,
      },
      capabilities: [
        'project.lifecycle',
        'hardware.tree',
        'plcsoftware',
        'blocks.list',
        'blocks.export_import',
        'tags.crud',
        'compile',
        's7.read_write',
      ],
    };
  }

  async connectTia(uiMode: UiMode = config.uiMode): Promise<TiaStatus> {
    this.tiaConnected = true;
    this.uiMode = uiMode;
    return this.getStatus();
  }

  async disconnectTia(): Promise<void> {
    this.tiaConnected = false;
    this.uiMode = null;
  }

  private summaries(): ProjectSummary[] {
    return [...this.projects.values()].map((p) => ({
      name: p.name,
      path: p.path,
      directory: p.directory,
      dirty: p.dirty,
    }));
  }

  async listProjects(): Promise<ProjectSummary[]> {
    return this.summaries();
  }

  async openProject(filePath: string, _upgrade = false): Promise<ProjectSummary> {
    const normalized = path.resolve(filePath);
    const existing = this.projects.get(normalized);
    if (existing) {
      this.tiaConnected = true;
      return { name: existing.name, path: existing.path, directory: existing.directory, dirty: existing.dirty };
    }
    // Restore a previously exported mock snapshot if present.
    const snapshotPath = `${normalized}.mock.json`;
    if (await fileExists(snapshotPath)) {
      const snapshot = JSON.parse(await fs.readFile(snapshotPath, 'utf8')) as MockSnapshot;
      const project = buildDemoProject(snapshot.name, normalized);
      project.devices = snapshot.devices;
      project.plcSoftware = snapshot.plcSoftware;
      project.memory = new Map(Object.entries(snapshot.memory).map(([k, v]) => [k, Uint8Array.from(v)]));
      this.projects.set(normalized, project);
      this.tiaConnected = true;
      return { name: project.name, path: project.path, directory: project.directory, dirty: false };
    }
    throw new Error(
      `Mock backend has no project at "${normalized}". Use createProject, or switch to TIA_MCP_BACKEND=openness to open a real .ap18 project.`
    );
  }

  async createProject(directory: string, name: string): Promise<ProjectSummary> {
    if (!name || !/^[\w\-. ]+$/.test(name)) throw new Error(`Invalid project name: ${name}`);
    const filePath = path.join(path.resolve(directory), `${name}.ap18`);
    const project = buildDemoProject(name, filePath);
    project.dirty = true;
    this.projects.set(filePath, project);
    this.tiaConnected = true;
    return { name, path: filePath, directory: path.resolve(directory), dirty: true };
  }

  async saveProject(filePath?: string): Promise<void> {
    const project = this.requireProject(filePath);
    project.dirty = false;
    const snapshot: MockSnapshot = {
      name: project.name,
      path: project.path,
      devices: project.devices,
      plcSoftware: project.plcSoftware,
      memory: Object.fromEntries([...project.memory.entries()].map(([k, v]) => [k, Array.from(v)])),
    };
    await fs.mkdir(project.directory, { recursive: true });
    await fs.writeFile(`${project.path}.mock.json`, JSON.stringify(snapshot, null, 2), 'utf8');
    log('info', `Saved mock project snapshot: ${project.path}.mock.json`);
  }

  async closeProject(filePath?: string): Promise<void> {
    const project = this.requireProject(filePath);
    this.projects.delete(project.path);
  }

  private requireProject(projectPath?: string): MockProject {
    if (projectPath) {
      const found = this.projects.get(path.resolve(projectPath));
      if (!found) throw new Error(`Project not open: ${projectPath}`);
      return found;
    }
    const first = this.projects.values().next().value;
    if (!first) throw new Error('No project is open. Call tia_open_project or tia_create_project first.');
    return first;
  }

  private requirePlcSoftware(project: MockProject, swPath?: string): MockPlcSoftware {
    if (swPath) {
      const found = project.plcSoftware.find((s) => s.path === swPath || s.name === swPath);
      if (!found) throw new Error(`PLC software not found: ${swPath}`);
      return found;
    }
    const first = project.plcSoftware[0];
    if (!first) throw new Error('No PLC software found in project');
    return first;
  }

  async getHardwareTree(projectPath?: string): Promise<DeviceNode[]> {
    return this.requireProject(projectPath).devices;
  }

  async listPlcSoftware(projectPath?: string): Promise<PlcSoftwareInfo[]> {
    return this.requireProject(projectPath).plcSoftware.map((s) => ({
      name: s.name,
      deviceName: s.deviceName,
      path: s.path,
    }));
  }

  async listBlocks(projectPath?: string, plcSoftwarePath?: string): Promise<BlockInfo[]> {
    const sw = this.requirePlcSoftware(this.requireProject(projectPath), plcSoftwarePath);
    return sw.blocks.map(({ content: _content, ...info }) => info);
  }

  async getBlockSource(
    projectPath: string,
    blockPath: string,
    format: 'xml' | 'scl' = 'xml'
  ): Promise<BlockSource> {
    const project = this.requireProject(projectPath);
    for (const sw of project.plcSoftware) {
      const block = sw.blocks.find((b) => b.path === blockPath || b.name === blockPath);
      if (block) {
        return {
          path: block.path,
          format,
          content: format === 'xml' ? block.content : `// ${block.type}${block.number ?? ''} "${block.name}" (${block.language ?? 'SCL'})\n// Mock source representation\n`,
        };
      }
    }
    throw new Error(`Block not found: ${blockPath}`);
  }

  async importBlock(
    projectPath: string,
    plcSoftwarePath: string,
    xmlContent: string,
    options: 'none' | 'override' = 'override'
  ): Promise<BlockInfo> {
    const sw = this.requirePlcSoftware(this.requireProject(projectPath), plcSoftwarePath);
    const name = /<SW\.Blocks\.[^>]*\s+Name="([^"]+)"/.exec(xmlContent)?.[1];
    const type = (/<BlockType>(\w+)<\/BlockType>/.exec(xmlContent)?.[1] ?? 'FB') as BlockType;
    const numberText = /<Number>(\d+)<\/Number>/.exec(xmlContent)?.[1];
    const language = /<ProgrammingLanguage>(\w+)<\/ProgrammingLanguage>/.exec(xmlContent)?.[1] ?? 'SCL';
    if (!name) throw new Error('Invalid SimaticML: missing Name attribute on SW.Blocks.* element');
    const number = numberText !== undefined ? Number(numberText) : null;
    const existingIndex = sw.blocks.findIndex((b) => b.name === name || (number !== null && b.number === number && b.type === type));
    if (existingIndex >= 0 && options !== 'override') {
      throw new Error(`Block "${name}" already exists (use options="override" to replace)`);
    }
    const block: MockBlock = {
      name,
      number,
      type,
      language,
      path: `${sw.path}/Blocks/${type}${number ?? ''} [${name}]`,
      plcSoftwarePath: sw.path,
      content: xmlContent,
    };
    if (existingIndex >= 0) sw.blocks[existingIndex] = block;
    else sw.blocks.push(block);
    this.requireProject(projectPath).dirty = true;
    const { content: _content, ...info } = block;
    return info;
  }

  async listTagTables(projectPath?: string, plcSoftwarePath?: string): Promise<TagTableInfo[]> {
    const sw = this.requirePlcSoftware(this.requireProject(projectPath), plcSoftwarePath);
    return sw.tagTables.map((t) => ({ name: t.name, path: t.path, tagCount: t.tags.length }));
  }

  async listTags(
    projectPath?: string,
    plcSoftwarePath?: string,
    tagTableName?: string
  ): Promise<TagInfo[]> {
    const sw = this.requirePlcSoftware(this.requireProject(projectPath), plcSoftwarePath);
    const tables = tagTableName ? sw.tagTables.filter((t) => t.name === tagTableName) : sw.tagTables;
    if (tagTableName && tables.length === 0) throw new Error(`Tag table not found: ${tagTableName}`);
    return tables.flatMap((t) => t.tags);
  }

  async createTag(
    projectPath: string,
    plcSoftwarePath: string,
    tagTableName: string,
    tag: TagCreateInput
  ): Promise<TagInfo> {
    const sw = this.requirePlcSoftware(this.requireProject(projectPath), plcSoftwarePath);
    const table = sw.tagTables.find((t) => t.name === tagTableName);
    if (!table) throw new Error(`Tag table not found: ${tagTableName}`);
    if (table.tags.some((t) => t.name.toLowerCase() === tag.name.toLowerCase())) {
      throw new Error(`Tag "${tag.name}" already exists in ${tagTableName}`);
    }
    parseAddress(tag.address); // validate syntax
    const created: MockTag = {
      name: tag.name,
      dataType: tag.dataType,
      address: tag.address.toUpperCase(),
      comment: tag.comment ?? '',
      path: `${table.path}/${tag.name}`,
      tagTable: table.name,
    };
    table.tags.push(created);
    this.requireProject(projectPath).dirty = true;
    return created;
  }

  async deleteTag(
    projectPath: string,
    plcSoftwarePath: string,
    tagTableName: string,
    tagName: string
  ): Promise<void> {
    const sw = this.requirePlcSoftware(this.requireProject(projectPath), plcSoftwarePath);
    const table = sw.tagTables.find((t) => t.name === tagTableName);
    if (!table) throw new Error(`Tag table not found: ${tagTableName}`);
    const index = table.tags.findIndex((t) => t.name === tagName);
    if (index < 0) throw new Error(`Tag "${tagName}" not found in ${tagTableName}`);
    table.tags.splice(index, 1);
    this.requireProject(projectPath).dirty = true;
  }

  async compile(projectPath?: string, targetPath?: string): Promise<CompileResult> {
    const project = this.requireProject(projectPath);
    return {
      success: true,
      target: targetPath ?? project.plcSoftware[0]?.path ?? project.name,
      durationMs: 42,
      messages: [
        { severity: 'Information', code: 0, message: `Compilation of "${project.name}" completed without errors.` },
      ],
    };
  }

  async exportProject(projectPath: string, outputDirectory: string): Promise<{ file: string; bytes: number }> {
    const project = this.requireProject(projectPath);
    const outDir = path.resolve(outputDirectory);
    await fs.mkdir(outDir, { recursive: true });
    const file = path.join(outDir, `${project.name}.ap18.export.xml`);
    const lines: string[] = [
      '<?xml version="1.0" encoding="utf-8"?>',
      `<Document><Engineering version="V18" /><Project Name="${project.name}">`,
      '  <Devices>',
      ...project.devices.map((d) => `    <Device Name="${d.name}" OrderNumber="${d.orderNumber ?? ''}" />`),
      '  </Devices>',
    ];
    for (const sw of project.plcSoftware) {
      lines.push(`  <PlcSoftware Path="${sw.path}">`);
      for (const block of sw.blocks) lines.push(`    <Block Name="${block.name}" Type="${block.type}" Number="${block.number ?? 0}" />`);
      for (const table of sw.tagTables) {
        lines.push(`    <TagTable Name="${table.name}">`);
        for (const tag of table.tags) {
          lines.push(`      <Tag Name="${tag.name}" DataType="${tag.dataType}" Address="${tag.address}" />`);
        }
        lines.push('    </TagTable>');
      }
      lines.push('  </PlcSoftware>');
    }
    lines.push('</Project></Document>');
    const content = lines.join('\n') + '\n';
    await fs.writeFile(file, content, 'utf8');
    return { file, bytes: Buffer.byteLength(content, 'utf8') };
  }

  async s7Connect(input: S7ConnectInput): Promise<PlcConnectionInfo> {
    this.s7Info = {
      connected: true,
      provider: 'mock',
      ip: input.ip,
      rack: input.rack ?? 0,
      slot: input.slot ?? 1,
      port: input.port ?? 102,
      cpuType: input.cpuType ?? 'S71500',
      endpoint: `${input.ip}:${input.port ?? 102} (rack ${input.rack ?? 0}/slot ${input.slot ?? 1})`,
    };
    return this.s7Info;
  }

  async s7Disconnect(): Promise<void> {
    this.s7Info = { ...this.s7Info, connected: false, endpoint: '' };
  }

  async s7GetInfo(): Promise<PlcConnectionInfo> {
    return this.s7Info;
  }

  private requireMemory(area: S7Area, dbNumber: number): Uint8Array {
    const key = area === 'DB' ? `DB${dbNumber}` : area;
    let mem = this.projects.values().next().value?.memory.get(key);
    if (!mem) {
      if (area === 'DB') {
        mem = makeMemory(key, 256);
        for (const project of this.projects.values()) project.memory.set(key, mem);
      } else {
        throw new Error(`S7 area ${key} is not available in mock backend`);
      }
    }
    return mem;
  }

  async s7ReadBytes(area: S7Area, dbNumber: number, offset: number, length: number): Promise<number[]> {
    if (!this.s7Info.connected) throw new Error('S7 is not connected. Call s7_connect first.');
    if (offset < 0 || length < 0) throw new Error('Negative offset or length');
    const mem = this.requireMemory(area, dbNumber);
    if (offset + length > mem.length) {
      throw new Error(`Address out of range: ${area}${dbNumber ? dbNumber : ''} offset ${offset}+${length} > ${mem.length}`);
    }
    return Array.from(mem.slice(offset, offset + length));
  }

  async s7WriteBytes(area: S7Area, dbNumber: number, offset: number, bytes: number[]): Promise<void> {
    if (!this.s7Info.connected) throw new Error('S7 is not connected. Call s7_connect first.');
    if (offset < 0) throw new Error('Negative offset');
    const mem = this.requireMemory(area, dbNumber);
    if (offset + bytes.length > mem.length) {
      throw new Error(`Address out of range: ${area}${dbNumber ? dbNumber : ''} offset ${offset}+${bytes.length} > ${mem.length}`);
    }
    mem.set(bytes, offset);
  }

  async dispose(): Promise<void> {}
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}
