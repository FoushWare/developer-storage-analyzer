import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { z } from 'zod';

export interface LoadResult<T> {
  value: T;
  /** Set when the file existed but could not be parsed/validated; it was moved aside. */
  recoveredFrom: string | null;
}

/** Ensure a private (0700) directory exists. */
export async function ensurePrivateDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  try {
    await fs.chmod(dir, 0o700);
  } catch {
    /* best effort on filesystems without POSIX modes */
  }
}

/** Atomically write a file with 0600 permissions (write temp file, fsync, rename). */
export async function writeFileAtomic(file: string, data: string): Promise<void> {
  await ensurePrivateDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  const fh = await fs.open(tmp, 'wx', 0o600);
  try {
    await fh.writeFile(data, 'utf8');
    await fh.sync();
  } finally {
    await fh.close();
  }
  try {
    await fs.rename(tmp, file);
  } catch (err) {
    await fs.rm(tmp, { force: true });
    throw err;
  }
}

/**
 * Versioned JSON document store validated with a Zod schema. Corrupted or
 * incompatible files are moved aside (`*.corrupt-<ts>`) and replaced with defaults
 * instead of crashing the application.
 */
export class JsonStore<S extends z.ZodType> {
  constructor(
    readonly file: string,
    private readonly schema: S,
    private readonly defaults: () => z.infer<S>,
  ) {}

  async load(): Promise<LoadResult<z.infer<S>>> {
    let raw: string;
    try {
      raw = await fs.readFile(this.file, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT')
        return { value: this.defaults(), recoveredFrom: null };
      throw err;
    }
    try {
      const parsed = this.schema.safeParse(JSON.parse(raw));
      if (parsed.success) return { value: parsed.data, recoveredFrom: null };
    } catch {
      /* fall through to recovery */
    }
    const aside = `${this.file}.corrupt-${Date.now()}`;
    await fs.rename(this.file, aside).catch(() => undefined);
    return { value: this.defaults(), recoveredFrom: aside };
  }

  async save(value: z.infer<S>): Promise<void> {
    const parsed = this.schema.parse(value);
    await writeFileAtomic(this.file, JSON.stringify(parsed, null, 2) + '\n');
  }

  async delete(): Promise<void> {
    await fs.rm(this.file, { force: true });
  }
}
