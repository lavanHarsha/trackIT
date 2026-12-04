import { aessiv, gcm } from '@noble/ciphers/aes.js';
import Dexie, { type DBCore, type DBCoreCursor, type DBCoreIndex, type DBCoreKeyRange, type DBCoreTableSchema, type Transaction } from 'dexie';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const keyTable = 'archiveKeys';
const privateIndexes = new Set(['videoId', 'channelId', 'playlistId', 'eventId', 'pattern', 'tags', 'category', 'tag']);
type Row = Record<string, unknown>;
type KeyPath = DBCoreIndex['keyPath'];
type DeviceKeys = { id: string; wrapping: CryptoKey; nonce: Uint8Array<ArrayBuffer>; wrapped: ArrayBuffer };
type ArchiveKeys = { record: Uint8Array; lookup: Uint8Array };
type Shape = { primary: KeyPath; fields: Set<string> };

async function generateDeviceKeys(): Promise<DeviceKeys> {
  const wrapping = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const raw = crypto.getRandomValues(new Uint8Array(96));
  const wrapped = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, wrapping, raw);
  raw.fill(0);
  return { id: 'profile', wrapping, nonce, wrapped };
}

async function unlock(device: DeviceKeys): Promise<ArchiveKeys> {
  const raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: device.nonce }, device.wrapping, device.wrapped));
  return { record: raw.subarray(0, 32), lookup: raw.subarray(32) };
}

function shape(schema: DBCoreTableSchema): Shape {
  const fields = [schema.primaryKey, ...schema.indexes].flatMap(index => index.keyPath ?? []);
  return { primary: schema.primaryKey.keyPath, fields: new Set(fields) };
}

function indexValue(keys: ArchiveKeys, path: KeyPath, value: unknown, decrypt = false): unknown {
  if (Array.isArray(path) && Array.isArray(value)) return value.map((part, index) => indexValue(keys, path[index] ?? null, part, decrypt));
  if (typeof path !== 'string' || !privateIndexes.has(path) || value == null) return value;
  // Equal identifiers need equal lookup keys. AES-SIV authenticates deterministic index entries.
  const cipher = () => aessiv(keys.lookup, encoder.encode(path));
  if (!decrypt && typeof value === 'string') return cipher().encrypt(encoder.encode(value));
  if (decrypt && (value instanceof ArrayBuffer || value instanceof Uint8Array)) return decoder.decode(cipher().decrypt(new Uint8Array(value)));
  return value;
}

function box(keys: ArchiveKeys, data: Uint8Array, binding: Uint8Array) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = gcm(keys.record, nonce, binding).encrypt(data);
  const result = new Uint8Array(12 + ciphertext.length);
  result.set(nonce);
  result.set(ciphertext, 12);
  return result;
}

function unbox(keys: ArchiveKeys, data: Uint8Array, binding: Uint8Array) {
  return gcm(keys.record, data.subarray(0, 12), binding).decrypt(data.subarray(12));
}

function binding(name: string, primary: KeyPath, row: Row) {
  return encoder.encode(JSON.stringify([name, typeof primary === 'string' ? row[primary] : null]));
}

function seal(keys: ArchiveKeys, name: string, schema: Shape, row: Row): Row {
  const indexed: Row = {};
  const content: Row = {};
  for (const [field, value] of Object.entries(row)) {
    if (schema.fields.has(field)) {
      indexed[field] = Array.isArray(value) ? value.map(v => indexValue(keys, field, v)) : indexValue(keys, field, value);
    } else content[field] = value;
  }
  const aad = binding(name, schema.primary, row);
  if (name === 'restoreQueue' && content.file instanceof Uint8Array) {
    indexed.attachment = box(keys, content.file, aad);
    delete content.file;
  }
  indexed.sealed = box(keys, encoder.encode(JSON.stringify(content)), aad);
  return indexed;
}

function unpack(keys: ArchiveKeys, name: string, schema: Shape, row: Row | undefined) {
  if (!row) return undefined;
  if (!(row.sealed instanceof Uint8Array)) throw new Error('This archive contains an unreadable encrypted record.');
  const result: Row = {};
  for (const field of schema.fields) {
    if (!(field in row)) continue;
    const value = row[field];
    result[field] = Array.isArray(value) ? value.map(v => indexValue(keys, field, v, true)) : indexValue(keys, field, value, true);
  }
  const aad = binding(name, schema.primary, result);
  Object.assign(result, JSON.parse(decoder.decode(unbox(keys, row.sealed, aad))));
  if (name === 'restoreQueue' && row.attachment instanceof Uint8Array) {
    result.file = new Blob([new Uint8Array(unbox(keys, row.attachment, aad))], { type: 'application/json' });
  }
  return result;
}

async function prepare(row: Row): Promise<Row> {
  return row.file instanceof Blob ? { ...row, file: new Uint8Array(await row.file.arrayBuffer()) } : row;
}

// Install below Dexie's cache and live-query layers. Application queries continue to use logical keys.
export function protectArchive(database: Dexie) {
  let keys: ArchiveKeys | undefined;
  database.use({ stack: 'dbcore', name: 'trackit-local-archive', level: -5, create(down: DBCore): DBCore {
    return { ...down, table(name) {
      const table = down.table(name);
      if (name === keyTable) return table;
      const schema = shape(table.schema);
      const pk = (value: unknown, decrypt = false) => keys ? indexValue(keys, schema.primary, value, decrypt) : value;
      const range = (path: KeyPath, value: DBCoreKeyRange) => keys ? { ...value,
        lower: indexValue(keys, path, value.lower), upper: indexValue(keys, path, value.upper) } : value;
      const translate = <T extends { query: { index: DBCoreIndex; range: DBCoreKeyRange } }>(req: T) => ({
        ...req, query: { ...req.query, range: range(req.query.index.keyPath, req.query.range) },
      });
      const read = (row: Row | undefined) => keys ? unpack(keys, name, schema, row) : row;
      return { ...table,
        mutate(req) {
          const current = keys;
          if (!current) return table.mutate(req); // Only possible in migrations of pre-encryption schema versions.
          if (req.type === 'deleteRange') return table.mutate({ ...req, range: range(schema.primary, req.range) });
          if (req.type === 'delete') return table.mutate({ ...req, keys: req.keys.map(value => pk(value)) });
          const write = (inputs: readonly Row[]) => table.mutate({ ...req, values: inputs.map(row => seal(current, name, schema, row)), keys: req.keys?.map(value => pk(value)) })
            .then(result => ({ ...result, lastResult: pk(result.lastResult, true), results: result.results?.map(value => pk(value, true)) }));
          return name === 'restoreQueue' ? Dexie.waitFor(Promise.all(req.values.map(prepare))).then(write) : write(req.values);
        },
        get(req) { return table.get({ ...req, key: pk(req.key) }).then(read); },
        getMany(req) { return table.getMany({ ...req, keys: req.keys.map(value => pk(value)) }).then(rows => rows.map(read)); },
        query(req) {
          return table.query(translate(req)).then(result => ({ result: req.values ? result.result.map(read) : result.result.map(value => pk(value, true)) }));
        },
        count(req) { return table.count(translate(req)); },
        openCursor(req) {
          return table.openCursor(translate(req)).then(cursor => {
            if (!cursor || !keys) return cursor;
            const current = keys;
            const path = req.query.index.keyPath;
            return Object.create(cursor, {
              key: { get: () => indexValue(current, path, cursor.key, true) },
              primaryKey: { get: () => pk(cursor.primaryKey, true) },
              value: { get: () => read(cursor.value) },
              continue: { value: (value?: unknown) => cursor.continue(indexValue(current, path, value)) },
              continuePrimaryKey: { value: (value: unknown, primary: unknown) => cursor.continuePrimaryKey(indexValue(current, path, value), pk(primary)) },
            }) as DBCoreCursor;
          });
        },
      };
    } };
  } });

  async function initialize(tx: Transaction) {
    const device = await Dexie.waitFor(generateDeviceKeys());
    await tx.table(keyTable).add(device);
    keys = await Dexie.waitFor(unlock(device));
  }
  database.on('populate', initialize);
  database.on('ready', async () => {
    const device = await database.table<DeviceKeys>(keyTable).get('profile');
    if (!device) throw new Error('The local archive key is missing. Restore a backup in a new profile.');
    keys = await unlock(device);
  }, true);

  return async function migrate(tx: Transaction) {
    await initialize(tx);
    // Use native cursors here because existing primary keys and rows are still in the old representation.
    // This versionchange transaction either converts the entire profile or rolls it all back.
    for (const name of tx.storeNames.filter(name => name !== keyTable)) {
      const store = tx.idbtrans.objectStore(name);
      const schema: Shape = { primary: store.keyPath, fields: new Set([store.keyPath, ...Array.from(store.indexNames, index => store.index(index).keyPath)].flatMap(path => path ?? [])) };
      await new Promise<void>((resolve, reject) => {
        const request = store.openCursor();
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) { resolve(); return; }
          if (cursor.value.sealed instanceof Uint8Array) { cursor.continue(); return; }
          function write(row: Row) {
            try {
              // Some primary keys move from strings to binary tokens.
              const encoded = seal(keys!, name, schema, row);
              cursor!.delete();
              store.add(encoded);
              cursor!.continue();
            } catch (error) { reject(error); }
          }
          if (cursor.value.file instanceof Blob) Dexie.waitFor(prepare(cursor.value)).then(write, reject);
          else write(cursor.value);
        };
      });
    }
  };
}
