import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { TiaBackend } from '../types.js';
import { registerEngineeringTools } from './engineering.js';
import { registerOnlineTools } from './online.js';

export function registerAllTools(server: McpServer, backend: TiaBackend): void {
  registerEngineeringTools(server, backend);
  registerOnlineTools(server, backend);

  server.registerResource(
    'tia-status',
    'tia://status',
    {
      title: 'TIA Portal V18 连接器状态',
      description: '当前后端模式、博途连接状态、已打开项目与 S7 连接信息',
      mimeType: 'application/json',
    },
    async () => ({
      contents: [
        {
          uri: 'tia://status',
          mimeType: 'application/json',
          text: JSON.stringify(await backend.getStatus(), null, 2),
        },
      ],
    })
  );

  server.registerResource(
    's7-address-guide',
    'tia://s7-address-guide',
    {
      title: 'S7 地址格式速查',
      description: 's7_read / s7_write 支持的 SIMATIC 地址语法与数据类型',
      mimeType: 'text/plain',
    },
    async () => ({
      contents: [
        {
          uri: 'tia://s7-address-guide',
          mimeType: 'text/plain',
          text: [
            'S7 地址格式（大端字节序）：',
            '  DB1.DBX0.0  数据块位（bool）',
            '  DB1.DBB2    数据块字节（byte）',
            '  DB1.DBW4    数据块字（word / int）',
            '  DB1.DBD6    数据块双字（dword / dint / real）',
            '  I0.0 / IB1 / IW2 / ID4   输入过程映像',
            '  Q0.0 / QB1 / QW2 / QD4   输出过程映像',
            '  M0.0 / MB1 / MW2 / MD4   位存储器',
            '显式 dataType 可覆盖默认推断：bool, byte, word, dword, int, dint, real, lreal, string',
            'string 采用 S7 String 格式（2 字节头 + 最多 80 字节字符，共 82 字节）',
          ].join('\n'),
        },
      ],
    })
  );
}
