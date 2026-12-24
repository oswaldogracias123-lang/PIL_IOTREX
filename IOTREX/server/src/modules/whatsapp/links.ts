import crypto from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { LANG_CODES } from '../../lib/languages.js';
import { farmSnapshotSchema } from '../agents/schemas.js';

const CODE_LIFETIME_MS = 15 * 60_000;
/** No 0, O, 1, I or L, which look alike. */
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export const farmDataSchema = z.object({ language: z.enum(LANG_CODES).default('en'), farm: farmSnapshotSchema.nullable().default(null) });
export type FarmData = z.infer<typeof farmDataSchema>;

const linkSchema = farmDataSchema.extend({ userId: z.string(), phone: z.string(), updatedAt: z.number() });
export type Link = z.infer<typeof linkSchema>;

/** Which WhatsApp number belongs to which account, with the last farm data the app sent. */
export class LinkStore {
  private links: Link[] = [];
  private codes = new Map<string, FarmData & { userId: string; until: number }>();

  /** Without a file the links are only kept while the server runs. */
  constructor(private readonly file: string | null) {
    if (!file) return;
    try {
      this.links = z.array(linkSchema).parse(JSON.parse(readFileSync(file, 'utf8')));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') console.error('[IOTREX whatsapp] The saved links could not be read:', err);
    }
  }

  private save() {
    if (!this.file) return;
    mkdirSync(path.dirname(this.file), { recursive: true });
    // Renaming keeps the old file whole when the server stops while writing.
    writeFileSync(`${this.file}.tmp`, JSON.stringify(this.links), { mode: 0o600 });
    renameSync(`${this.file}.tmp`, this.file);
  }

  createCode(userId: string, data: FarmData): string {
    for (const [code, entry] of this.codes) if (entry.userId === userId || entry.until < Date.now()) this.codes.delete(code);
    const code = Array.from({ length: 8 }, () => CODE_LETTERS[crypto.randomInt(CODE_LETTERS.length)]).join('');
    this.codes.set(code, { ...data, userId, until: Date.now() + CODE_LIFETIME_MS });
    return code;
  }

  /** Links the phone when the code is right. A code works once. */
  useCode(code: string, phone: string): Link | null {
    const entry = this.codes.get(code);
    this.codes.delete(code);
    if (!entry || entry.until < Date.now()) return null;
    const link: Link = { userId: entry.userId, phone, language: entry.language, farm: entry.farm, updatedAt: Date.now() };
    this.links = [...this.links.filter((l) => l.userId !== entry.userId && l.phone !== phone), link];
    this.save();
    return link;
  }

  byUser = (userId: string) => this.links.find((l) => l.userId === userId) ?? null;
  byPhone = (phone: string) => this.links.find((l) => l.phone === phone) ?? null;

  update(userId: string, data: FarmData): boolean {
    const link = this.byUser(userId);
    if (!link) return false;
    Object.assign(link, data, { updatedAt: Date.now() });
    this.save();
    return true;
  }

  remove(link: Link) {
    this.links = this.links.filter((l) => l !== link);
    this.save();
  }
}
