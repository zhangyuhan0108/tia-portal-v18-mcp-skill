/** Shared domain types for the TIA Portal V18 MCP connector. */

export type BackendMode = 'mock' | 'openness';
export type UiMode = 'WithUserInterface' | 'WithoutUserInterface';
export type S7Provider = 'mock' | 's7net';
export type S7Area = 'I' | 'Q' | 'M' | 'DB';
export type S7DataType =
  | 'bool'
  | 'byte'
  | 'word'
  | 'dword'
  | 'int'
  | 'dint'
  | 'real'
  | 'lreal'
  | 'string';
export type CpuType =
  | 'S7200'
  | 'S7300'
  | 'S7400'
  | 'S71200'
  | 'S71500'
  | 'S71500T'
  | 'S7300T'
  | 'S7400T';

export interface TiaStatus {
  backend: BackendMode;
  portalVersion: string;
  openness: {
    connected: boolean;
    uiMode: UiMode | null;
    dllPath: string;
    dllAvailable: boolean;
  };
  projects: ProjectSummary[];
  s7: {
    connected: boolean;
    provider: S7Provider;
    endpoint: string | null;
  };
  capabilities: string[];
}

export interface ProjectSummary {
  name: string;
  path: string;
  directory: string;
  dirty: boolean;
}

export interface DeviceNode {
  name: string;
  type: string;
  typeIdentifier?: string;
  orderNumber?: string;
  path: string;
  children: DeviceNode[];
}

export interface PlcSoftwareInfo {
  name: string;
  deviceName: string;
  path: string;
}

export type BlockType = 'OB' | 'FB' | 'FC' | 'DB' | 'UDT' | 'unknown';

export interface BlockInfo {
  name: string;
  number: number | null;
  type: BlockType;
  language: string | null;
  path: string;
  plcSoftwarePath: string;
}

export interface TagTableInfo {
  name: string;
  path: string;
  tagCount: number;
}

export interface TagInfo {
  name: string;
  dataType: string;
  address: string;
  comment: string;
  path: string;
  tagTable: string;
}

export interface CompileMessage {
  severity: 'Error' | 'Warning' | 'Information' | 'Unknown';
  code: number | string | null;
  message: string;
  path?: string;
}

export interface CompileResult {
  success: boolean;
  messages: CompileMessage[];
  durationMs: number;
  target: string;
}

export interface BlockSource {
  path: string;
  format: 'xml' | 'scl';
  content: string;
}

export interface PlcConnectionInfo {
  connected: boolean;
  provider: S7Provider;
  ip: string;
  rack: number;
  slot: number;
  port: number;
  cpuType: CpuType;
  endpoint: string;
}

export interface S7ReadResult {
  address: string;
  dataType: S7DataType;
  value: number | boolean | string;
  rawHex: string;
  byteLength: number;
}

export interface S7WriteResult {
  address: string;
  dataType: S7DataType;
  writtenValue: number | boolean | string;
  rawHex: string;
  byteLength: number;
}

export interface TagCreateInput {
  name: string;
  dataType: string;
  address: string;
  comment?: string;
}

export interface S7ConnectInput {
  ip: string;
  rack?: number;
  slot?: number;
  port?: number;
  cpuType?: CpuType;
}

/** Backend contract shared by the Openness bridge and the in-memory simulator. */
export interface TiaBackend {
  readonly mode: BackendMode;
  readonly s7Provider: S7Provider;

  getStatus(): Promise<TiaStatus>;

  // TIA Portal lifecycle
  connectTia(uiMode?: UiMode): Promise<TiaStatus>;
  disconnectTia(): Promise<void>;

  // Project lifecycle
  listProjects(): Promise<ProjectSummary[]>;
  openProject(path: string, upgrade?: boolean): Promise<ProjectSummary>;
  createProject(directory: string, name: string): Promise<ProjectSummary>;
  saveProject(path?: string): Promise<void>;
  closeProject(path?: string): Promise<void>;

  // Engineering objects
  getHardwareTree(projectPath?: string): Promise<DeviceNode[]>;
  listPlcSoftware(projectPath?: string): Promise<PlcSoftwareInfo[]>;
  listBlocks(projectPath?: string, plcSoftwarePath?: string): Promise<BlockInfo[]>;
  getBlockSource(projectPath: string, blockPath: string, format?: 'xml' | 'scl'): Promise<BlockSource>;
  importBlock(
    projectPath: string,
    plcSoftwarePath: string,
    xmlContent: string,
    options?: 'none' | 'override'
  ): Promise<BlockInfo>;
  listTagTables(projectPath?: string, plcSoftwarePath?: string): Promise<TagTableInfo[]>;
  listTags(projectPath?: string, plcSoftwarePath?: string, tagTableName?: string): Promise<TagInfo[]>;
  createTag(
    projectPath: string,
    plcSoftwarePath: string,
    tagTableName: string,
    tag: TagCreateInput
  ): Promise<TagInfo>;
  deleteTag(
    projectPath: string,
    plcSoftwarePath: string,
    tagTableName: string,
    tagName: string
  ): Promise<void>;
  compile(projectPath?: string, targetPath?: string): Promise<CompileResult>;
  exportProject(projectPath: string, outputDirectory: string): Promise<{ file: string; bytes: number }>;

  // S7 online data
  s7Connect(input: S7ConnectInput): Promise<PlcConnectionInfo>;
  s7Disconnect(): Promise<void>;
  s7GetInfo(): Promise<PlcConnectionInfo>;
  s7ReadBytes(area: S7Area, dbNumber: number, offset: number, length: number): Promise<number[]>;
  s7WriteBytes(area: S7Area, dbNumber: number, offset: number, bytes: number[]): Promise<void>;

  dispose(): Promise<void>;
}
