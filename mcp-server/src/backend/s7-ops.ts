import {
  byteLengthFor,
  decodeValue,
  encodeValue,
  formatHex,
  parseAddress,
  resolveDataType,
} from '../s7-address.js';
import type { S7DataType, S7ReadResult, S7WriteResult, TiaBackend } from '../types.js';

let writeQueue: Promise<unknown> = Promise.resolve();

function serialize<T>(task: () => Promise<T>): Promise<T> {
  const result = writeQueue.then(task, task);
  writeQueue = result.catch(() => undefined);
  return result;
}

/** Read one typed S7 value through the backend's raw byte interface. */
export async function readTyped(
  backend: TiaBackend,
  address: string,
  dataType?: S7DataType
): Promise<S7ReadResult> {
  const parsed = parseAddress(address);
  const type = resolveDataType(parsed, dataType);
  const length = byteLengthFor(type);
  const bytes = await backend.s7ReadBytes(parsed.area, parsed.dbNumber, parsed.byteOffset, length);
  return {
    address: parsed.address,
    dataType: type,
    value: decodeValue(type, bytes, parsed.bitOffset),
    rawHex: formatHex(bytes),
    byteLength: length,
  };
}

/** Write one typed S7 value; bit writes preserve the other 7 bits of the byte. */
export async function writeTyped(
  backend: TiaBackend,
  address: string,
  value: number | boolean | string,
  dataType?: S7DataType
): Promise<S7WriteResult> {
  return serialize(async () => {
    const parsed = parseAddress(address);
    const type = resolveDataType(parsed, dataType);
    const length = byteLengthFor(type);
    let existingByte = 0;
    if (type === 'bool') {
      const current = await backend.s7ReadBytes(parsed.area, parsed.dbNumber, parsed.byteOffset, 1);
      existingByte = current[0];
    }
    const bytes = encodeValue(type, value, parsed.bitOffset, existingByte);
    await backend.s7WriteBytes(parsed.area, parsed.dbNumber, parsed.byteOffset, bytes);
    return {
      address: parsed.address,
      dataType: type,
      writtenValue: value,
      rawHex: formatHex(bytes),
      byteLength: length,
    };
  });
}
