import { lstat, mkdir, readlink } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Temporary storage may be cleared when the development environment restarts.
const cache = fileURLToPath(new URL("../.next/dev/cache/turbopack", import.meta.url));
try {
  if ((await lstat(cache)).isSymbolicLink()) {
    const target = resolve(dirname(cache), await readlink(cache));
    await mkdir(target, { recursive: true });
  }
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
