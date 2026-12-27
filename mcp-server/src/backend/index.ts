import { config } from '../config.js';
import type { TiaBackend } from '../types.js';
import { MockBackend } from './mock.js';
import { OpennessBackend } from './openness.js';

export function createBackend(): TiaBackend {
  return config.backend === 'openness' ? new OpennessBackend() : new MockBackend();
}
