import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { decodeValue, encodeValue, parseAddress } from '../dist/s7-address.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverEntry = path.resolve(__dirname, '..', 'dist', 'index.js');

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverEntry],
  env: { ...process.env, TIA_MCP_BACKEND: 'mock', TIA_MCP_LOG_LEVEL: 'error' },
});
const client = new Client({ name: 'tia-mcp-smoke-test', version: '1.0.0' }, { capabilities: {} });
await client.connect(transport);

async function call(name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) {
    throw new Error(`${name} failed: ${result.content?.map((c) => c.text).join('\n')}`);
  }
  return JSON.parse(result.content[0].text);
}

test('S7 address parsing and big-endian codec', () => {
  assert.deepEqual(parseAddress('db1.dbx2.3'), {
    address: 'DB1.DBX2.3',
    area: 'DB',
    dbNumber: 1,
    byteOffset: 2,
    bitOffset: 3,
    impliedType: 'bool',
  });
  assert.equal(parseAddress('MW10').impliedType, 'word');
  assert.equal(parseAddress('QW2').area, 'Q');
  assert.equal(decodeValue('word', [0x12, 0x34]), 0x1234);
  assert.equal(decodeValue('int', [0xff, 0xce]), -50);
  assert.equal(decodeValue('real', [0x42, 0x2a, 0x00, 0x00]), 42.5);
  assert.equal(decodeValue('bool', [0x08], 3), true);
  assert.equal(decodeValue('bool', [0x08], 2), false);
  assert.deepEqual(encodeValue('dint', -1), [0xff, 0xff, 0xff, 0xff]);
  assert.deepEqual(encodeValue('bool', false, 2, 0x0f), [0x0b]);
  const s7String = encodeValue('string', 'ABC');
  assert.equal(s7String.length, 82);
  assert.equal(s7String[0], 80);
  assert.equal(s7String[1], 3);
  assert.equal(decodeValue('string', s7String), 'ABC');
  assert.throws(() => parseAddress('X999'), /Invalid S7 address/);
});

test('tool catalog and resources', async () => {
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  assert.ok(names.length >= 25, `expected >=25 tools, got ${names.length}`);
  for (const required of [
    'tia_get_status',
    'tia_connect',
    'tia_open_project',
    'tia_get_hardware_tree',
    'tia_list_blocks',
    'tia_import_block',
    'tia_list_tags',
    'tia_create_tag',
    'tia_delete_tag',
    'tia_compile',
    'tia_export_project',
    's7_connect',
    's7_read',
    's7_write',
    's7_read_many',
  ]) {
    assert.ok(names.includes(required), `missing tool ${required}`);
  }
  const { resources } = await client.listResources();
  assert.ok(resources.some((r) => r.uri === 'tia://status'));
  const statusResource = await client.readResource({ uri: 'tia://status' });
  assert.equal(JSON.parse(statusResource.contents[0].text).backend, 'mock');
});

test('TIA Portal connection, projects and hardware', async () => {
  const status = await call('tia_get_status');
  assert.equal(status.backend, 'mock');
  assert.equal(status.portalVersion, 'V18');
  assert.equal(status.openness.connected, false);

  await call('tia_connect', { uiMode: 'WithoutUserInterface' });
  assert.equal((await call('tia_get_status')).openness.connected, true);

  const projects = await call('tia_list_projects');
  assert.equal(projects.length, 1);
  assert.equal(projects[0].name, 'DemoLine');

  const tree = await call('tia_get_hardware_tree');
  assert.equal(tree.length, 2);
  assert.equal(tree[0].children[0].name, 'CPU 1515-2 PN');
  assert.equal(tree[0].orderNumber, '6ES7515-2AM01-0AB0');

  const sw = await call('tia_list_plc_software');
  assert.equal(sw.length, 1);
});

test('blocks export/import and tags CRUD', async () => {
  const blocks = await call('tia_list_blocks', { type: 'FB' });
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].name, 'MotorCtrl');

  const source = await call('tia_get_block_source', { blockPath: 'Main' });
  assert.match(source.content, /<SW\.Blocks\.Program/);

  const imported = await call('tia_import_block', {
    xmlContent: `<?xml version="1.0" encoding="utf-8"?><Document><Engineering version="V18" /><SW.Blocks.Program ID="0" Name="BatchMix"><AttributeList><BlockType>FB</BlockType><Number>12</Number><ProgrammingLanguage>SCL</ProgrammingLanguage></AttributeList></SW.Blocks.Program></Document>`,
  });
  assert.equal(imported.name, 'BatchMix');
  assert.equal((await call('tia_list_blocks', { type: 'FB' })).length, 2);

  const tables = await call('tia_list_tag_tables');
  assert.equal(tables.length, 2);
  const tags = await call('tia_list_tags', { tagTableName: 'Process tags' });
  assert.equal(tags.length, 4);
  assert.equal(tags[0].name, 'Setpoint');

  const created = await call('tia_create_tag', {
    tagTableName: 'Process tags',
    name: 'Torque',
    dataType: 'Real',
    address: 'DB1.DBD20',
    comment: 'Drive torque',
  });
  assert.equal(created.address, 'DB1.DBD20');
  assert.equal((await call('tia_list_tags', { filter: 'torque' })).length, 1);

  await call('tia_delete_tag', { tagTableName: 'Process tags', tagName: 'Torque', confirm: true });
  assert.equal((await call('tia_list_tags', { filter: 'torque' })).length, 0);

  const compile = await call('tia_compile');
  assert.equal(compile.success, true);
});

test('project lifecycle and XML export', async () => {
  const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tia-mcp-test-'));
  const exported = await call('tia_export_project', { outputDirectory: outDir });
  assert.ok(exported.bytes > 100);
  const xml = await fs.readFile(exported.file, 'utf8');
  assert.match(xml, /<Project Name="DemoLine">/);

  const created = await call('tia_create_project', { directory: outDir, name: 'UnitTestLine' });
  assert.equal(created.name, 'UnitTestLine');
  await call('tia_save_project', { path: created.path });
  await call('tia_close_project', { path: created.path });
  assert.equal((await call('tia_list_projects')).length, 1);

  const reopened = await call('tia_open_project', { path: created.path });
  assert.equal(reopened.name, 'UnitTestLine');
  assert.equal((await call('tia_list_projects')).length, 2);
  await fs.rm(outDir, { recursive: true, force: true });
});

test('S7 online typed reads, writes and batch', async () => {
  const info = await call('s7_connect', { ip: '192.168.0.1', rack: 0, slot: 1, cpuType: 'S71500' });
  assert.equal(info.connected, true);
  assert.equal(info.provider, 'mock');

  assert.equal((await call('s7_read', { address: 'DB1.DBD0', dataType: 'real' })).value, 42.5);
  assert.equal((await call('s7_read', { address: 'DB1.DBW4', dataType: 'int' })).value, 100);
  assert.equal((await call('s7_read', { address: 'DB1.DBX6.0' })).value, true);
  assert.equal((await call('s7_read', { address: 'DB1.DBB10', dataType: 'string' })).value, 'TIA-V18');
  assert.equal((await call('s7_read', { address: 'M0.0' })).value, false);
  assert.equal((await call('s7_read', { address: 'M3.1' })).value, true);
  assert.equal((await call('s7_read', { address: 'MD0', dataType: 'dint' })).value, 1234);

  // Bit write must preserve remaining bits of DB1.DBB6
  await call('s7_write', { address: 'DB1.DBX6.0', value: false });
  assert.equal((await call('s7_read', { address: 'DB1.DBX6.0' })).value, false);
  assert.equal((await call('s7_read', { address: 'DB1.DBB6' })).value, 0);
  assert.equal((await call('s7_read', { address: 'DB1.DBB7' })).value, 7);

  await call('s7_write', { address: 'DB1.DBD0', value: 88.25, dataType: 'real' });
  assert.equal((await call('s7_read', { address: 'DB1.DBD0', dataType: 'real' })).value, 88.25);

  const many = await call('s7_read_many', {
    items: [
      { address: 'DB1.DBD0', dataType: 'real' },
      { address: 'Q0.0' },
      { address: 'BAD_ADDRESS' },
    ],
  });
  assert.equal(many[0].value, 88.25);
  assert.equal(many[1].ok, true);
  assert.equal(many[2].ok, false);

  await call('s7_disconnect');
  assert.equal((await call('s7_get_info')).connected, false);
});

test('openness backend starts and reports DLL status without crashing', async () => {
  const opennessTransport = new StdioClientTransport({
    command: process.execPath,
    args: [serverEntry],
    env: { ...process.env, TIA_MCP_BACKEND: 'openness', TIA_MCP_LOG_LEVEL: 'error' },
  });
  const opennessClient = new Client({ name: 'tia-mcp-openness-test', version: '1.0.0' }, { capabilities: {} });
  await opennessClient.connect(opennessTransport);
  const result = await opennessClient.callTool({ name: 'tia_get_status', arguments: {} });
  assert.equal(result.isError, undefined);
  const status = JSON.parse(result.content[0].text);
  assert.equal(status.backend, 'openness');
  assert.equal(status.portalVersion, 'V18');
  assert.equal(typeof status.openness.dllAvailable, 'boolean');
  await opennessClient.close();
});

test('close connection', async () => {
  await client.close();
});
