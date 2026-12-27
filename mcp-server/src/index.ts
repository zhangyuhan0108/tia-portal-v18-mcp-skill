#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createBackend } from './backend/index.js';
import { config, log } from './config.js';
import { registerAllTools } from './tools/index.js';

const server = new McpServer({
  name: 'tia-portal-v18-mcp',
  version: '1.0.0',
});

const backend = createBackend();
registerAllTools(server, backend);

const transport = new StdioServerTransport();
await server.connect(transport);
log('info', `TIA Portal V18 MCP server ready (backend=${config.backend}, s7=${config.s7Provider})`);

let closing = false;
async function shutdown(): Promise<void> {
  if (closing) return;
  closing = true;
  try {
    await backend.dispose();
    await server.close();
  } catch (err) {
    log('error', `Shutdown error: ${(err as Error).message}`);
  }
  process.exit(0);
}

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
