import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getCacheDir } from './config.js';

function hostKey(host) {
  return crypto.createHash('sha256').update(host).digest('hex').slice(0, 16);
}

export function createCache(host, env = process.env, profile = 'default') {
  const directory = path.join(getCacheDir(env), hostKey(host), hostKey(profile));
  const read = name => {
    try { return JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8')); } catch { return undefined; }
  };
  const write = (name, value) => {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const target = path.join(directory, name);
    const temporary = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(temporary, target);
  };
  return { directory, read, write };
}

export function detailCacheName(id) {
  return `api-${String(id).replace(/[^a-zA-Z0-9_-]/g, '_')}.json`;
}
