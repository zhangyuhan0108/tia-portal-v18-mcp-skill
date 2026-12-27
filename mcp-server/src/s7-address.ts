import type { S7Area, S7DataType } from './types.js';

export interface ParsedAddress {
  /** Canonical address string, e.g. DB1.DBD0 */
  address: string;
  area: S7Area;
  dbNumber: number;
  byteOffset: number;
  /** Set only for bit-addressed values such as I0.0 or DB1.DBX2.3 */
  bitOffset: number | null;
  impliedType: S7DataType;
}

export class S7AddressError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'S7AddressError';
  }
}

const TYPE_LENGTH: Partial<Record<S7DataType, number>> = {
  byte: 1,
  word: 2,
  int: 2,
  dword: 4,
  dint: 4,
  real: 4,
  lreal: 8,
};

export const S7_STRING_MAX_LENGTH = 80;
export const S7_STRING_BLOCK_LENGTH = S7_STRING_MAX_LENGTH + 2;

/** Parse SIMATIC addresses: DB1.DBX0.0, DB1.DBB2, DB1.DBW4, DB1.DBD6, I0.0, IB1, QW2, MD4 ... */
export function parseAddress(raw: string, explicitType?: S7DataType): ParsedAddress {
  const input = raw.trim().toUpperCase();
  const dbMatch = /^DB(\d+)\.(DBX(\d+)(?:\.([0-7]))?|DBB(\d+)|DBW(\d+)|DBD(\d+))$/.exec(input);

  if (dbMatch) {
    const dbNumber = Number(dbMatch[1]);
    if (dbNumber < 1 || dbNumber > 65535) throw new S7AddressError(`DB number out of range: ${dbNumber}`);
    if (dbMatch[3] !== undefined) {
      const byteOffset = Number(dbMatch[3]);
      const bitOffset = dbMatch[4] !== undefined ? Number(dbMatch[4]) : 0;
      return {
        address: `DB${dbNumber}.DBX${byteOffset}.${bitOffset}`,
        area: 'DB',
        dbNumber,
        byteOffset,
        bitOffset,
        impliedType: 'bool',
      };
    }
    const selector = dbMatch[2].slice(2, 3);
    const byteOffset = Number(dbMatch[5] ?? dbMatch[6] ?? dbMatch[7]);
    const impliedType: S7DataType =
      selector === 'B' ? 'byte' : selector === 'W' ? 'word' : 'dword';
    return {
      address: `DB${dbNumber}.DB${selector}${byteOffset}`,
      area: 'DB',
      dbNumber,
      byteOffset,
      bitOffset: null,
      impliedType,
    };
  }

  const directBit = /^([IQM])(\d+)\.([0-7])$/.exec(input);
  if (directBit) {
    return {
      address: `${directBit[1]}${Number(directBit[2])}.${Number(directBit[3])}`,
      area: directBit[1] as S7Area,
      dbNumber: 0,
      byteOffset: Number(directBit[2]),
      bitOffset: Number(directBit[3]),
      impliedType: 'bool',
    };
  }

  const directWord = /^([IQM])([BWD])(\d+)$/.exec(input);
  if (directWord) {
    const impliedType: S7DataType =
      directWord[2] === 'B' ? 'byte' : directWord[2] === 'W' ? 'word' : 'dword';
    return {
      address: `${directWord[1]}${directWord[2]}${Number(directWord[3])}`,
      area: directWord[1] as S7Area,
      dbNumber: 0,
      byteOffset: Number(directWord[3]),
      bitOffset: null,
      impliedType,
    };
  }

  // Plain numeric bit address, e.g. "M0.0" without explicit dot is already covered.
  throw new S7AddressError(
    `Invalid S7 address "${raw}". Examples: DB1.DBX0.0, DB1.DBW4, DB1.DBD0, I0.0, QB2, MW10, ID4`
  );
}

export function resolveDataType(parsed: ParsedAddress, explicitType?: S7DataType): S7DataType {
  if (explicitType) {
    if (parsed.bitOffset !== null && explicitType !== 'bool') {
      throw new S7AddressError(`Bit address ${parsed.address} requires dataType "bool"`);
    }
    return explicitType;
  }
  return parsed.impliedType;
}

export function byteLengthFor(dataType: S7DataType): number {
  if (dataType === 'bool') return 1;
  if (dataType === 'string') return S7_STRING_BLOCK_LENGTH;
  const length = TYPE_LENGTH[dataType];
  if (length === undefined) throw new S7AddressError(`Unsupported dataType: ${dataType}`);
  return length;
}

export function formatHex(bytes: number[]): string {
  return '0x' + bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function decodeValue(
  dataType: S7DataType,
  bytes: number[],
  bitOffset: number | null = null
): number | boolean | string {
  const expected = byteLengthFor(dataType);
  if (bytes.length < expected) {
    throw new S7AddressError(`Need ${expected} bytes to decode ${dataType}, got ${bytes.length}`);
  }

  if (dataType === 'bool') {
    if (bitOffset === null || bitOffset < 0 || bitOffset > 7) {
      throw new S7AddressError('Bit offset (0..7) is required for bool values');
    }
    return ((bytes[0] >> bitOffset) & 1) === 1;
  }

  const view = new DataView(Uint8Array.from(bytes.slice(0, expected)).buffer);
  switch (dataType) {
    case 'byte':
      return view.getUint8(0);
    case 'word':
      return view.getUint16(0, false);
    case 'int':
      return view.getInt16(0, false);
    case 'dword':
      return view.getUint32(0, false);
    case 'dint':
      return view.getInt32(0, false);
    case 'real':
      return view.getFloat32(0, false);
    case 'lreal':
      return view.getFloat64(0, false);
    case 'string': {
      const maxLen = view.getUint8(0);
      const actualLen = Math.min(view.getUint8(1), maxLen, Math.max(0, bytes.length - 2));
      return Buffer.from(bytes.slice(2, 2 + actualLen)).toString('utf8');
    }
    default:
      throw new S7AddressError(`Unsupported dataType: ${dataType}`);
  }
}

/** Encode a JS value into S7 big-endian bytes. For bool, pass the existing byte for bit-preserving writes. */
export function encodeValue(
  dataType: S7DataType,
  value: number | boolean | string,
  bitOffset: number | null = null,
  existingByte = 0
): number[] {
  if (dataType === 'bool') {
    if (typeof value !== 'boolean') throw new S7AddressError('bool value must be true or false');
    if (bitOffset === null || bitOffset < 0 || bitOffset > 7) {
      throw new S7AddressError('Bit offset (0..7) is required for bool values');
    }
    const mask = 1 << bitOffset;
    return [value ? existingByte | mask : existingByte & ~mask];
  }

  const length = byteLengthFor(dataType);
  const buffer = new ArrayBuffer(length);
  const view = new DataView(buffer);

  switch (dataType) {
    case 'byte':
      assertNumber(value, dataType);
      assertRange(value, 0, 255, dataType);
      view.setUint8(0, Number(value));
      break;
    case 'word':
      assertNumber(value, dataType);
      assertRange(value, 0, 65535, dataType);
      view.setUint16(0, Number(value), false);
      break;
    case 'int':
      assertNumber(value, dataType);
      assertRange(value, -32768, 32767, dataType);
      view.setInt16(0, Number(value), false);
      break;
    case 'dword':
      assertNumber(value, dataType);
      assertRange(value, 0, 4294967295, dataType);
      view.setUint32(0, Number(value), false);
      break;
    case 'dint':
      assertNumber(value, dataType);
      assertRange(value, -2147483648, 2147483647, dataType);
      view.setInt32(0, Number(value), false);
      break;
    case 'real':
      assertNumber(value, dataType);
      view.setFloat32(0, Number(value), false);
      break;
    case 'lreal':
      assertNumber(value, dataType);
      view.setFloat64(0, Number(value), false);
      break;
    case 'string': {
      if (typeof value !== 'string') throw new S7AddressError('string value must be a string');
      const encoded = Buffer.from(value, 'utf8');
      if (encoded.length > S7_STRING_MAX_LENGTH) {
        throw new S7AddressError(`S7 string exceeds ${S7_STRING_MAX_LENGTH} characters`);
      }
      view.setUint8(0, S7_STRING_MAX_LENGTH);
      view.setUint8(1, encoded.length);
      for (let i = 0; i < encoded.length; i++) view.setUint8(2 + i, encoded[i]);
      break;
    }
    default:
      throw new S7AddressError(`Unsupported dataType: ${dataType}`);
  }
  return Array.from(new Uint8Array(buffer));
}

function assertNumber(value: unknown, type: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new S7AddressError(`${type} value must be a finite number`);
  }
}

function assertRange(value: number, min: number, max: number, type: string): void {
  if (value < min || value > max || !Number.isInteger(value)) {
    throw new S7AddressError(`${type} value ${value} must be an integer in [${min}, ${max}]`);
  }
}
