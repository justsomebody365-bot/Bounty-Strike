// File-backed profile store. Single JSON file, debounced atomic writes.
// For production scale, swap this for Postgres/Redis behind the same 5 methods (byToken, get, create, save, all).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { MemoryStore } from '../shared/hub.js';
import { newProfile, setName } from '../shared/progression.js';

export class FileStore extends MemoryStore {
  constructor(dir, log) {
    super();
    this.dir = dir; this.file = path.join(dir, 'store.json'); this.log = log || console.log;
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(this.file)) {
      try { this.load(JSON.parse(fs.readFileSync(this.file, 'utf8'))); this.log('store_loaded', this.profiles.size, 'profiles'); }
      catch (e) { const bad = this.file + '.corrupt-' + Date.now(); fs.renameSync(this.file, bad); this.log('store_corrupt_moved', bad); }
    }
    this.timer = null; this.dirty = false;
    this.persist = () => this.schedule();
  }
  async create(name) {
    const id = 'p_' + crypto.randomBytes(6).toString('hex');
    const token = crypto.randomBytes(24).toString('base64url');
    const p = newProfile(id, 'Agent ' + crypto.randomInt(100, 1000));
    if (name) setName(p, name);
    this.profiles.set(id, p); this.tokens.set(token, id); this.schedule();
    return { token, profile: p };
  }
  schedule() {
    this.dirty = true;
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 1500);
  }
  flush() {
    if (!this.dirty) return;
    this.dirty = false;
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.toJSON()));
    fs.renameSync(tmp, this.file);
  }
}
