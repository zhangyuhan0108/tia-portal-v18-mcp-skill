import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { TiaBackend } from '../types.js';

export function ok(data: unknown): CallToolResult {
  const text = data === undefined ? JSON.stringify({ ok: true }) : JSON.stringify(data, null, 2);
  return {
    content: [{ type: 'text', text: text ?? JSON.stringify({ ok: true }) }],
  };
}

export function fail(error: unknown): CallToolResult {
  const message = error instanceof Error ? error.message : String(error);
  return {
    isError: true,
    content: [{ type: 'text', text: `Error: ${message}` }],
  };
}

export async function run(fn: () => unknown | Promise<unknown>): Promise<CallToolResult> {
  try {
    return ok(await fn());
  } catch (error) {
    return fail(error);
  }
}

export const projectPath = z.string().optional().describe('TIA Portal 项目路径 (.ap18)，省略时使用当前打开的项目');
export const plcSoftwarePath = z.string().optional().describe('PlcSoftware 路径，省略时自动选择第一个');

export async function resolveProjectPath(
  backend: TiaBackend,
  explicit?: string
): Promise<string> {
  if (explicit) return explicit;
  const projects = await backend.listProjects();
  if (!projects.length) throw new Error('No project is open. Call tia_open_project or tia_create_project first.');
  return projects[0].path;
}

export async function resolveSwPath(
  backend: TiaBackend,
  explicitProject?: string,
  explicitSw?: string
): Promise<{ project: string; software: string }> {
  const project = await resolveProjectPath(backend, explicitProject);
  if (explicitSw) return { project, software: explicitSw };
  const list = await backend.listPlcSoftware(project);
  if (!list.length) throw new Error('No PLC software found in project');
  return { project, software: list[0].path };
}

export const READ_ONLY = { readOnlyHint: true, idempotentHint: true, openWorldHint: false } as const;
export const WRITE = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } as const;
