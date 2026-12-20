import fs from "node:fs/promises";
import path from "node:path";

export interface ImageStore {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<{ data: Buffer; contentType: string } | null>;
  remove(key: string): Promise<void>;
}

/**
 * Local filesystem store for development and tests. Production should swap in
 * a private bucket implementation; the rest of the app only sees this interface.
 */
export class LocalImageStore implements ImageStore {
  constructor(private readonly rootDir: string) {}

  private resolve(key: string): string {
    const safeKey = key.replace(/\\/g, "/");
    if (safeKey.includes("..") || path.isAbsolute(safeKey)) {
      throw new Error("invalid image key");
    }
    return path.join(this.rootDir, safeKey);
  }

  private contentTypePath(key: string): string {
    return `${this.resolve(key)}.content-type`;
  }

  async put(key: string, data: Buffer, contentType: string): Promise<void> {
    const filePath = this.resolve(key);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, data);
    await fs.writeFile(this.contentTypePath(key), contentType, "utf8");
  }

  async get(key: string): Promise<{ data: Buffer; contentType: string } | null> {
    try {
      const [data, contentType] = await Promise.all([
        fs.readFile(this.resolve(key)),
        fs.readFile(this.contentTypePath(key), "utf8"),
      ]);
      return { data, contentType };
    } catch {
      return null;
    }
  }

  async remove(key: string): Promise<void> {
    await Promise.all([
      fs.rm(this.resolve(key), { force: true }),
      fs.rm(this.contentTypePath(key), { force: true }),
    ]);
  }
}
