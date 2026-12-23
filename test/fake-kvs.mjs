// Mimics @forge/kvs 2.x: missing keys give undefined, bad keys and values are refused, queries page by cursor.
const KEY = /^(?!\s+$)[a-zA-Z0-9:._\s\-#]+$/;
const reject = (code) => { throw Object.assign(new Error(code), { name: 'ForgeKvsAPIError', code }); };
const check = (key) => {
  if (typeof key !== 'string' || key.length > 500 || !KEY.test(key)) reject('INVALID_KEY');
};

export function fakeKvs() {
  const map = new Map();
  const options = new Map();
  const secrets = new Map();
  return {
    map,
    options,
    secrets,
    delete: async (key) => { check(key); map.delete(key); },
    getSecret: async (key) => { check(key); return structuredClone(secrets.get(key)); },
    setSecret: async (key, value, opts) => {
      check(key);
      if (opts?.keyPolicy === 'FAIL_IF_EXISTS' && secrets.has(key)) reject('KEY_ALREADY_EXISTS');
      secrets.set(key, structuredClone(value));
    },
    get: async (key) => { check(key); return structuredClone(map.get(key)); },
    set: async (key, value, opts) => {
      check(key);
      if (value === undefined || value === null) reject('INVALID_VALUE');
      if (Buffer.byteLength(JSON.stringify(value)) > 240 * 1024) reject('MAX_SIZE');
      if (opts?.keyPolicy === 'FAIL_IF_EXISTS' && map.has(key)) reject('KEY_ALREADY_EXISTS');
      map.set(key, structuredClone(value));
      options.set(key, opts);
    },
    query() {
      let prefix = '';
      let max = 10;
      let after = '';
      const q = {
        where: (property, c) => {
          if (property !== 'key' || c.condition !== 'BEGINS_WITH') reject('INVALID_QUERY');
          prefix = c.values[0];
          return q;
        },
        limit: (n) => { if (!(n >= 1 && n <= 100)) reject('INVALID_LIMIT'); max = n; return q; },
        cursor: (c) => { after = c; return q; },
        getMany: async () => {
          const keys = [...map.keys()].filter((k) => k.startsWith(prefix) && k > after).sort();
          const results = keys.slice(0, max).map((key) => ({ key, value: structuredClone(map.get(key)) }));
          return { results, nextCursor: keys.length > max ? results.at(-1).key : undefined };
        }
      };
      return q;
    }
  };
}
