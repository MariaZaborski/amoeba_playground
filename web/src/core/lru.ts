// A map that keeps only the `limit` entries used most recently.

export interface Lru<K, V> {
  get(key: K): V | undefined;
  set(key: K, value: V): void;
  clear(): void;
  readonly size: number;
}

export function createLru<K, V>(limit: number): Lru<K, V> {
  const map = new Map<K, V>(); // insertion order: least recently used first
  return {
    get(key) {
      const value = map.get(key);
      if (value !== undefined) {
        map.delete(key);
        map.set(key, value);
      }
      return value;
    },
    set(key, value) {
      map.delete(key);
      map.set(key, value);
      while (map.size > limit) map.delete(map.keys().next().value as K);
    },
    clear() {
      map.clear();
    },
    get size() {
      return map.size;
    },
  };
}
