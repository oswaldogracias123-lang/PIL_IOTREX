import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ZodObject, ZodRawShape } from 'zod';
import {
  activitySchema,
  cropCycleSchema,
  expenseSchema,
  harvestSchema,
  inspectionSchema,
  irrigationSchema,
  saleSchema,
} from '../src/lib/schemas.js';

const migrationsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../supabase/migrations');
const sql = readdirSync(migrationsDir)
  .sort()
  .map((file) => readFileSync(path.join(migrationsDir, file), 'utf8'))
  .join('\n');

/** Column name -> whether an insert must provide it. */
function tableColumns(table: string): Map<string, boolean> {
  const start = sql.indexOf(`CREATE TABLE IF NOT EXISTS public.${table} (`);
  if (start < 0) throw new Error(`No migration creates ${table}`);
  const body = sql.slice(sql.indexOf('(', start) + 1, sql.indexOf('\n);', start));
  const columns = new Map<string, boolean>();
  for (const line of body.split('\n')) {
    const match = /^ {2}([a-z_][a-z0-9_]*)\s+[A-Z]/.exec(line);
    if (match) columns.set(match[1]!, /NOT NULL/.test(line) && !/DEFAULT/.test(line));
  }
  return columns;
}

const cases: Array<[string, ZodObject<ZodRawShape>, string[]]> = [
  ['crop_cycles', cropCycleSchema, ['farm_id']],
  ['farm_activities', activitySchema, ['farm_id', 'recorded_by']],
  ['irrigation_records', irrigationSchema, ['farm_id']],
  ['expenses', expenseSchema, ['farm_id']],
  ['harvest_records', harvestSchema, ['farm_id']],
  ['sales_records', saleSchema, ['farm_id', 'revenue']],
  ['inspections', inspectionSchema, ['farm_id', 'inspector_id']],
];

describe('API request schemas match the database columns', () => {
  it.each(cases)('%s', (table, schema, addedByServer) => {
    const columns = tableColumns(table);
    const written = [...Object.keys(schema.shape), ...addedByServer];
    expect(written.filter((key) => !columns.has(key))).toEqual([]);

    const alwaysPresent = Object.entries(schema.shape)
      .filter(([, field]) => !field.isOptional() || field.safeParse(undefined).data !== undefined)
      .map(([key]) => key)
      .concat(addedByServer);
    const missing = [...columns].filter(([name, required]) => required && !alwaysPresent.includes(name));
    expect(missing).toEqual([]);
  });
});
