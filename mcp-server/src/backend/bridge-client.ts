import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import readline from 'node:readline';
import { config, log } from '../config.js';

interface BridgeResponse {
  id: number;
  ok: boolean;
  data?: unknown;
  error?: string;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: NodeJS.Timeout;
}

/** Client for a persistent PowerShell JSON-lines bridge. */
export class BridgeClient {
  private child: ChildProcessWithoutNullStreams | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private exited = false;

  constructor(
    private readonly scriptPath: string,
    private readonly args: string[] = [],
    private readonly name: string = 'bridge'
  ) {}

  get alive(): boolean {
    return this.child !== null && !this.exited;
  }

  private ensureStarted(): ChildProcessWithoutNullStreams {
    if (this.child && !this.exited) return this.child;
    const shell = process.env.TIA_POWERSHELL || 'powershell.exe';
    const args = [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      this.scriptPath,
      ...this.args,
    ];
    log('info', `Starting ${this.name}: ${shell} ${args.join(' ')}`);
    this.child = spawn(shell, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.exited = false;

    const rl = readline.createInterface({ input: this.child.stdout });
    rl.on('line', (line) => {
      if (!line.trim()) return;
      let response: BridgeResponse;
      try {
        response = JSON.parse(line) as BridgeResponse;
      } catch {
        log('error', `${this.name}: malformed JSON line: ${line.slice(0, 300)}`);
        return;
      }
      const entry = this.pending.get(response.id);
      if (!entry) return;
      this.pending.delete(response.id);
      clearTimeout(entry.timer);
      if (response.ok) entry.resolve(response.data);
      else entry.reject(new Error(response.error || `${this.name} returned an error`));
    });

    this.child.stderr.on('data', (chunk: Buffer) => {
      log('debug', `${this.name}: ${chunk.toString('utf8').trimEnd()}`);
    });

    this.child.on('exit', (code, signal) => {
      this.exited = true;
      this.child = null;
      const error = new Error(`${this.name} process exited (code=${code}, signal=${signal})`);
      for (const [id, entry] of this.pending) {
        clearTimeout(entry.timer);
        entry.reject(error);
        this.pending.delete(id);
      }
    });

    return this.child;
  }

  async call<T>(cmd: string, params: object = {}, timeoutMs = config.bridgeTimeoutMs): Promise<T> {
    const child = this.ensureStarted();
    const id = this.nextId++;
    const payload = JSON.stringify({ id, cmd, params }) + '\n';

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${this.name} command "${cmd}" timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      child.stdin.write(payload, (err) => {
        if (err) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(err);
        }
      });
    });
  }

  async dispose(): Promise<void> {
    if (!this.child || this.exited) return;
    try {
      await this.call('disconnect', {}, 5000);
    } catch {
      // ignore shutdown errors
    }
    const child = this.child;
    child.stdin.end();
    child.kill();
    this.child = null;
    this.exited = true;
  }
}

/** Normalize PowerShell JSON conversions where a 0/1-element array may collapse to a scalar or null. */
export function asArray<T>(value: unknown): T[] {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? (value as T[]) : [value as T];
}
