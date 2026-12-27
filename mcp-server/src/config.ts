import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BackendMode, S7Provider, UiMode } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PACKAGE_ROOT = path.resolve(__dirname, '..');

function env(name: string, fallback: string): string {
  const value = process.env[name];
  return value !== undefined && value !== '' ? value : fallback;
}

function parseBackend(value: string): BackendMode {
  return value === 'openness' ? 'openness' : 'mock';
}

function parseS7Provider(value: string): S7Provider {
  return value === 's7net' ? 's7net' : 'mock';
}

function parseUiMode(value: string): UiMode {
  return value === 'WithUserInterface' ? 'WithUserInterface' : 'WithoutUserInterface';
}

export const config = {
  backend: parseBackend(env('TIA_MCP_BACKEND', 'mock').toLowerCase()),
  portalVersion: env('TIA_PORTAL_VERSION', 'V18'),
  opennessDll: env(
    'TIA_OPENNESS_DLL',
    'C:\\Program Files\\Siemens\\Automation\\Portal V18\\PublicAPI\\V18\\Siemens.Engineering.dll'
  ),
  uiMode: parseUiMode(env('TIA_OPENNESS_UI', 'WithoutUserInterface')),
  s7Provider: parseS7Provider(env('TIA_S7_PROVIDER', 'mock').toLowerCase()),
  s7NetDll: env('S7NET_DLL', path.join(PACKAGE_ROOT, 'bridge', 'lib', 'S7.Net.dll')),
  bridgeDir: path.join(PACKAGE_ROOT, 'bridge'),
  bridgeTimeoutMs: Number(env('TIA_MCP_BRIDGE_TIMEOUT_MS', '120000')),
  logLevel: env('TIA_MCP_LOG_LEVEL', 'warn'),
};

export function log(level: 'debug' | 'info' | 'warn' | 'error', ...args: unknown[]): void {
  const order = ['debug', 'info', 'warn', 'error'];
  if (order.indexOf(level) < order.indexOf(config.logLevel)) return;
  // Never write to stdout: stdio MCP reserves stdout for JSON-RPC frames.
  process.stderr.write(`[tia-mcp:${level}] ${args.map(String).join(' ')}\n`);
}
