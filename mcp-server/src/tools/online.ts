import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { readTyped, writeTyped } from '../backend/s7-ops.js';
import type { S7DataType, TiaBackend } from '../types.js';
import { READ_ONLY, run, WRITE } from './helpers.js';

const dataType = z
  .enum(['bool', 'byte', 'word', 'dword', 'int', 'dint', 'real', 'lreal', 'string'])
  .optional()
  .describe('显式数据类型；省略时按地址推断（DBX/I0.0→bool, B→byte, W→word, D→dword）');

const address = z
  .string()
  .min(1)
  .describe('S7 绝对地址，例如 DB1.DBX0.0, DB1.DBB2, DB1.DBW4, DB1.DBD0, I0.0, QW2, MW10, ID4');

export function registerOnlineTools(server: McpServer, backend: TiaBackend): void {
  server.registerTool(
    's7_connect',
    {
      title: '连接 S7 PLC',
      description: '建立到 S7-1200/1500/300/400 PLC 的在线连接（S7.Net 协议，端口 102）。注意工业安全：写操作会影响现场设备。',
      inputSchema: {
        ip: z.string().min(1).describe('PLC IP 地址'),
        rack: z.number().int().min(0).max(7).optional().describe('机架号，默认 0'),
        slot: z.number().int().min(0).max(31).optional().describe('插槽号，默认 1（S7-1500 通常为 1，S7-300/400 通常为 2）'),
        port: z.number().int().min(1).max(65535).optional().describe('S7 端口，默认 102'),
        cpuType: z
          .enum(['S7200', 'S7300', 'S7400', 'S71200', 'S71500', 'S71500T', 'S7300T', 'S7400T'])
          .optional()
          .describe('CPU 系列，默认 S71500'),
      },
      annotations: WRITE,
    },
    (input) => run(() => backend.s7Connect(input))
  );

  server.registerTool(
    's7_disconnect',
    {
      title: '断开 S7 PLC',
      description: '关闭与 PLC 的在线连接。',
      annotations: WRITE,
    },
    () => run(() => backend.s7Disconnect())
  );

  server.registerTool(
    's7_get_info',
    {
      title: '查看 S7 连接信息',
      description: '返回当前 PLC 连接参数、provider 与连接状态。',
      annotations: READ_ONLY,
    },
    () => run(() => backend.s7GetInfo())
  );

  server.registerTool(
    's7_read',
    {
      title: '读取 PLC 数据',
      description: '按绝对地址读取单个 S7 变量，返回解码值、原始十六进制与字节长度（大端字节序）。',
      inputSchema: { address, dataType },
      annotations: READ_ONLY,
    },
    ({ address: addr, dataType: type }) =>
      run(() => readTyped(backend, addr, type as S7DataType | undefined))
  );

  server.registerTool(
    's7_write',
    {
      title: '写入 PLC 数据',
      description: '按绝对地址写入单个 S7 变量。位写入会保留同字节其他位。请确认目标地址与工业现场安全！',
      inputSchema: {
        address,
        value: z.union([z.boolean(), z.number(), z.string()]).describe('待写入值：bool/数值/字符串'),
        dataType,
      },
      annotations: WRITE,
    },
    ({ address: addr, value, dataType: type }) =>
      run(() => writeTyped(backend, addr, value, type as S7DataType | undefined))
  );

  server.registerTool(
    's7_read_many',
    {
      title: '批量读取 PLC 数据',
      description: '一次读取多个地址；单项失败会返回该项 error 而不中断其余读取。',
      inputSchema: {
        items: z
          .array(
            z.object({
              address,
              dataType,
            })
          )
          .min(1)
          .max(100)
          .describe('待读取地址列表'),
      },
      annotations: READ_ONLY,
    },
    async ({ items }) => {
      const results = await Promise.all(
        items.map(async (item) => {
          try {
            return { ok: true as const, ...(await readTyped(backend, item.address, item.dataType as S7DataType | undefined)) };
          } catch (err) {
            return {
              ok: false as const,
              address: item.address,
              error: err instanceof Error ? err.message : String(err),
            };
          }
        })
      );
      return run(() => results);
    }
  );
}
