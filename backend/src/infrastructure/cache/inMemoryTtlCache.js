/**
 * Generic in-memory TTL cache adapter (interface ងាយប្ដូរទៅ Redis អនាគត)
 */
export const createTtlCache = ({ defaultTtlMs = 30_000 } = {}) => {
  const store = new Map();

  return {
    get(key) {
      const entry = store.get(String(key));
      if (!entry) return undefined;
      if (entry.expiresAt <= Date.now()) {
        store.delete(String(key));
        return undefined;
      }
      return entry.value;
    },

    set(key, value, ttlMs = defaultTtlMs) {
      if (ttlMs <= 0) return;
      store.set(String(key), {
        value,
        expiresAt: Date.now() + ttlMs,
      });
    },

    delete(key) {
      store.delete(String(key));
    },

    clear() {
      store.clear();
    },

    size() {
      return store.size;
    },
  };
};
