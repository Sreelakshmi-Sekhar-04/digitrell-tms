import { promises as fs } from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { env } from '../config/env';

/** Where uploaded files live. Local disk today; implement this interface for S3 or similar later. */
export interface FileStorage {
  /** Stores the bytes and returns an opaque key to keep in the database. */
  save(data: Buffer, ext: string, prefix?: string): Promise<string>;
  read(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
  /** Deletes every stored file whose key starts with a non-empty prefix (for self-contained temporary files). */
  deleteByPrefix(prefix: string): Promise<void>;
}

class LocalDiskStorage implements FileStorage {
  constructor(private dir: string) {}
  private resolve(key: string) {
    const p = path.resolve(this.dir, key);
    if (!p.startsWith(path.resolve(this.dir) + path.sep)) throw new Error('Bad storage key');
    return p;
  }
  async save(data: Buffer, ext: string, prefix = '') {
    const key = `${prefix}${randomUUID()}${ext}`;
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.resolve(key), data);
    return key;
  }
  read(key: string) {
    return fs.readFile(this.resolve(key));
  }
  async delete(key: string) {
    await fs.unlink(this.resolve(key)).catch(() => undefined);
  }
  async deleteByPrefix(prefix: string) {
    if (!prefix) return;
    const names = await fs.readdir(this.dir).catch(() => [] as string[]);
    await Promise.all(names.filter((n) => n.startsWith(prefix)).map((n) => this.delete(n)));
  }
}

export const storage: FileStorage = new LocalDiskStorage(env.uploadDir);
