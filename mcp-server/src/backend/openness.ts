import path from 'node:path';
import { config, log } from '../config.js';
import type {
  BlockInfo,
  BlockSource,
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
import { asArray, BridgeClient } from './bridge-client.js';

const OPENNESS_SCRIPT = path.join(config.bridgeDir, 'TiaOpennessBridge.ps1');
const S7NET_SCRIPT = path.join(config.bridgeDir, 'S7NetBridge.ps1');

interface BridgeStatus {
  connected: boolean;
  uiMode: string | null;
  dllPath: string;
  dllAvailable: boolean;
  projects: ProjectSummary[];
}

interface BridgeProject {
  name: string;
  path: string;
  directory?: string;
}

interface BridgeBlock {
  name: string;
  number: number | null;
  type: BlockInfo['type'];
  language: string | null;
  path: string;
  plcSoftwarePath: string;
}

interface BridgeTag {
  name: string;
  dataType: string;
  address: string;
  comment: string;
  path: string;
  tagTable: string;
}

export class OpennessBackend implements TiaBackend {
  readonly mode = 'openness' as const;
  readonly s7Provider: S7Provider;

  private readonly openness: BridgeClient;
  private readonly s7Net: BridgeClient | null;
  private uiMode: UiMode | null = null;
  private s7Info: PlcConnectionInfo;
  private mockMemory = new Map<string, Uint8Array>();

  constructor() {
    this.s7Provider = config.s7Provider;
    this.openness = new BridgeClient(
      OPENNESS_SCRIPT,
      ['-DllPath', config.opennessDll, '-UiMode', config.uiMode],
      'TiaOpennessBridge'
    );
    this.s7Net =
      this.s7Provider === 's7net'
        ? new BridgeClient(S7NET_SCRIPT, ['-DllPath', config.s7NetDll], 'S7NetBridge')
        : null;
    this.s7Info = {
      connected: false,
      provider: this.s7Provider,
      ip: '127.0.0.1',
      rack: 0,
      slot: 1,
      port: 102,
      cpuType: 'S71500',
      endpoint: '',
    };
  }

  async getStatus(): Promise<TiaStatus> {
    let bridge: BridgeStatus = {
      connected: false,
      uiMode: this.uiMode,
      dllPath: config.opennessDll,
      dllAvailable: false,
      projects: [],
    };
    try {
      bridge = await this.openness.call<BridgeStatus>('status', {}, 15000);
    } catch (err) {
      log('warn', `Openness bridge status unavailable: ${(err as Error).message}`);
    }
    let s7Connected = false;
    if (this.s7Net) {
      try {
        const status = await this.s7Net.call<{ connected: boolean; endpoint: string }>('status', {}, 5000);
        s7Connected = status.connected;
        this.s7Info.endpoint = status.endpoint || '';
      } catch {
        s7Connected = false;
      }
    } else {
      s7Connected = this.s7Info.connected;
    }
    return {
      backend: 'openness',
      portalVersion: config.portalVersion,
      openness: {
        connected: bridge.connected,
        uiMode: (bridge.uiMode as UiMode) ?? this.uiMode,
        dllPath: bridge.dllPath,
        dllAvailable: bridge.dllAvailable,
      },
      projects: asArray<ProjectSummary>(bridge.projects),
      s7: {
        connected: s7Connected,
        provider: this.s7Provider,
        endpoint: s7Connected ? this.s7Info.endpoint || null : null,
      },
      capabilities: [
        'project.lifecycle',
        'hardware.tree',
        'plcsoftware',
        'blocks.list',
        'blocks.export_import',
        'tags.crud',
        'compile',
        'project.export',
        's7.read_write',
      ],
    };
  }

  async connectTia(uiMode: UiMode = config.uiMode): Promise<TiaStatus> {
    await this.openness.call('connect', { uiMode });
    this.uiMode = uiMode;
    return this.getStatus();
  }

  async disconnectTia(): Promise<void> {
    await this.openness.call('disconnect');
    this.uiMode = null;
  }

  async listProjects(): Promise<ProjectSummary[]> {
    const result = await this.openness.call<{ projects: ProjectSummary[] }>('list_projects');
    return asArray<ProjectSummary>(result?.projects);
  }

  async openProject(filePath: string, upgrade = false): Promise<ProjectSummary> {
    const project = await this.openness.call<BridgeProject>('open_project', { path: filePath, upgrade });
    return { ...project, directory: project.directory ?? path.dirname(project.path), dirty: false };
  }

  async createProject(directory: string, name: string): Promise<ProjectSummary> {
    const project = await this.openness.call<BridgeProject>('create_project', { directory, name });
    return { ...project, directory: project.directory ?? path.dirname(project.path), dirty: true };
  }

  async saveProject(filePath?: string): Promise<void> {
    await this.openness.call('save_project', { path: filePath });
  }

  async closeProject(filePath?: string): Promise<void> {
    await this.openness.call('close_project', { path: filePath });
  }

  async getHardwareTree(projectPath?: string): Promise<DeviceNode[]> {
    const result = await this.openness.call<{ devices: DeviceNode[] }>('get_hardware_tree', { projectPath });
    return asArray<DeviceNode>(result?.devices);
  }

  async listPlcSoftware(projectPath?: string): Promise<PlcSoftwareInfo[]> {
    const result = await this.openness.call<{ plcSoftware: PlcSoftwareInfo[] }>('list_plc_software', {
      projectPath,
    });
    return asArray<PlcSoftwareInfo>(result?.plcSoftware);
  }

  async listBlocks(projectPath?: string, plcSoftwarePath?: string): Promise<BlockInfo[]> {
    const result = await this.openness.call<{ blocks: BridgeBlock[] }>('list_blocks', {
      projectPath,
      plcSoftwarePath,
    });
    return asArray<BridgeBlock>(result?.blocks).map((b) => ({
      name: b.name,
      number: b.number === null || b.number === undefined ? null : Number(b.number),
      type: b.type,
      language: b.language ?? null,
      path: b.path,
      plcSoftwarePath: b.plcSoftwarePath,
    }));
  }

  async getBlockSource(
    projectPath: string,
    blockPath: string,
    format: 'xml' | 'scl' = 'xml'
  ): Promise<BlockSource> {
    const result = await this.openness.call<BlockSource>('get_block_source', { projectPath, blockPath });
    return { ...result, format };
  }

  async importBlock(
    projectPath: string,
    plcSoftwarePath: string,
    xmlContent: string,
    options: 'none' | 'override' = 'override'
  ): Promise<BlockInfo> {
    return this.openness.call<BlockInfo>('import_block', {
      projectPath,
      plcSoftwarePath,
      xmlContent,
      options,
    });
  }

  async listTagTables(projectPath?: string, plcSoftwarePath?: string): Promise<TagTableInfo[]> {
    const result = await this.openness.call<{ tagTables: TagTableInfo[] }>('list_tag_tables', {
      projectPath,
      plcSoftwarePath,
    });
    return asArray<TagTableInfo>(result?.tagTables).map((t) => ({
      name: t.name,
      path: t.path,
      tagCount: Number(t.tagCount ?? 0),
    }));
  }

  async listTags(
    projectPath?: string,
    plcSoftwarePath?: string,
    tagTableName?: string
  ): Promise<TagInfo[]> {
    const result = await this.openness.call<{ tags: BridgeTag[] }>('list_tags', {
      projectPath,
      plcSoftwarePath,
      tagTableName,
    });
    return asArray<BridgeTag>(result?.tags);
  }

  async createTag(
    projectPath: string,
    plcSoftwarePath: string,
    tagTableName: string,
    tag: TagCreateInput
  ): Promise<TagInfo> {
    return this.openness.call<TagInfo>('create_tag', {
      projectPath,
      plcSoftwarePath,
      tagTableName,
      ...tag,
    });
  }

  async deleteTag(
    projectPath: string,
    plcSoftwarePath: string,
    tagTableName: string,
    tagName: string
  ): Promise<void> {
    await this.openness.call('delete_tag', { projectPath, plcSoftwarePath, tagTableName, tagName });
  }

  async compile(projectPath?: string, targetPath?: string): Promise<CompileResult> {
    return this.openness.call<CompileResult>('compile', { projectPath, targetPath });
  }

  async exportProject(
    projectPath: string,
    outputDirectory: string
  ): Promise<{ file: string; bytes: number }> {
    const result = await this.openness.call<{ files: string[] }>('export_blocks', {
      projectPath,
      outputDirectory,
    });
    const files = asArray<string>(result?.files);
    const project = (await this.listProjects()).find(
      (p) => path.resolve(p.path) === path.resolve(projectPath)
    );
    const name = project?.name ?? path.basename(projectPath, path.extname(projectPath));
    const summaryFile = path.join(path.resolve(outputDirectory), `${name}.ap18.export.xml`);
    const lines = [
      '<?xml version="1.0" encoding="utf-8"?>',
      `<Document><Engineering version="V18" /><Project Name="${name}">`,
      ...files.map((f) => `  <ExportedBlock File="${path.basename(f)}" />`),
      '</Project></Document>',
    ];
    const content = lines.join('\n') + '\n';
    const { writeFile, mkdir } = await import('node:fs/promises');
    await mkdir(path.resolve(outputDirectory), { recursive: true });
    await writeFile(summaryFile, content, 'utf8');
    return { file: summaryFile, bytes: Buffer.byteLength(content, 'utf8') };
  }

  async s7Connect(input: S7ConnectInput): Promise<PlcConnectionInfo> {
    if (this.s7Net) {
      const result = await this.s7Net.call<{ connected: boolean; endpoint: string }>('connect', input);
      this.s7Info = {
        connected: result.connected,
        provider: 's7net',
        ip: input.ip,
        rack: input.rack ?? 0,
        slot: input.slot ?? 1,
        port: input.port ?? 102,
        cpuType: input.cpuType ?? 'S71500',
        endpoint: result.endpoint,
      };
    } else {
      this.s7Info = {
        connected: true,
        provider: 'mock',
        ip: input.ip,
        rack: input.rack ?? 0,
        slot: input.slot ?? 1,
        port: input.port ?? 102,
        cpuType: input.cpuType ?? 'S71500',
        endpoint: `${input.ip}:${input.port ?? 102} (rack ${input.rack ?? 0}/slot ${input.slot ?? 1}, mock S7 memory)`,
      };
    }
    return this.s7Info;
  }

  async s7Disconnect(): Promise<void> {
    if (this.s7Net) await this.s7Net.call('disconnect');
    this.s7Info = { ...this.s7Info, connected: false, endpoint: '' };
  }

  async s7GetInfo(): Promise<PlcConnectionInfo> {
    return this.s7Info;
  }

  private memoryKey(area: S7Area, dbNumber: number): string {
    return area === 'DB' ? `DB${dbNumber}` : area;
  }

  private getMockMemory(area: S7Area, dbNumber: number): Uint8Array {
    const key = this.memoryKey(area, dbNumber);
    let mem = this.mockMemory.get(key);
    if (!mem) {
      mem = new Uint8Array(area === 'DB' ? 256 : 64);
      if (key === 'DB1') {
        new DataView(mem.buffer).setFloat32(0, 42.5, false);
        new DataView(mem.buffer).setInt16(4, 100, false);
        mem[6] = 0x01;
      }
      this.mockMemory.set(key, mem);
    }
    return mem;
  }

  async s7ReadBytes(area: S7Area, dbNumber: number, offset: number, length: number): Promise<number[]> {
    if (this.s7Net) {
      const result = await this.s7Net.call<{ bytes: number[] }>('read_bytes', {
        area,
        dbNumber,
        offset,
        length,
      });
      return asArray<number>(result?.bytes);
    }
    if (!this.s7Info.connected) throw new Error('S7 is not connected. Call s7_connect first.');
    const mem = this.getMockMemory(area, dbNumber);
    if (offset < 0 || offset + length > mem.length) throw new Error('S7 address out of range');
    return Array.from(mem.slice(offset, offset + length));
  }

  async s7WriteBytes(area: S7Area, dbNumber: number, offset: number, bytes: number[]): Promise<void> {
    if (this.s7Net) {
      await this.s7Net.call('write_bytes', { area, dbNumber, offset, bytes });
      return;
    }
    if (!this.s7Info.connected) throw new Error('S7 is not connected. Call s7_connect first.');
    const mem = this.getMockMemory(area, dbNumber);
    if (offset < 0 || offset + bytes.length > mem.length) throw new Error('S7 address out of range');
    mem.set(bytes, offset);
  }

  async dispose(): Promise<void> {
    await this.openness.dispose();
    if (this.s7Net) await this.s7Net.dispose();
  }
}
