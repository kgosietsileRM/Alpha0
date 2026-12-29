import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

export function newId(prefix) {
  return `${prefix}_${randomBytes(9).toString('base64url')}`;
}

const EMPTY = () => ({ version: 1, customers: {}, licenses: {}, orders: {}, events: {} });

/**
 * A tiny JSON-file store. It is intentionally boring: one process, synchronous
 * writes and an atomic rename. Swap it for Postgres when you outgrow a single
 * instance — the service only ever talks to this interface.
 */
export class LicenseStore {
  constructor(file) {
    this.file = file ? toPath(file) : null;
    this.data = this.#load();
  }

  #load() {
    if (!this.file) return EMPTY();
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8'));
      return { ...EMPTY(), ...parsed };
    } catch {
      return EMPTY();
    }
  }

  save() {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const temporary = `${this.file}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(this.data, null, 2)}\n`);
    renameSync(temporary, this.file);
  }

  customer(email) {
    const key = email.toLowerCase();
    if (!this.data.customers[key]) {
      this.data.customers[key] = { id: newId('cus'), email: key, createdAt: new Date().toISOString() };
      this.save();
    }
    return this.data.customers[key];
  }

  licensesForEmail(email) {
    const key = email.toLowerCase();
    return Object.values(this.data.licenses).filter((license) => license.email === key);
  }

  licenseByKeyHash(keyHash) {
    return Object.values(this.data.licenses).find((license) => license.keyHash === keyHash) ?? null;
  }

  license(id) {
    return this.data.licenses[id] ?? null;
  }

  putLicense(license) {
    this.data.licenses[license.id] = license;
    this.save();
    return license;
  }

  putOrder(order) {
    this.data.orders[order.id] = order;
    this.save();
    return order;
  }

  event(id) {
    return this.data.events[id] ?? null;
  }

  putEvent(id, value) {
    this.data.events[id] = value;
    this.save();
    return value;
  }
}

function toPath(file) {
  return file instanceof URL ? fileURLToPath(file) : String(file);
}
