const prefix = "bounce.pendingScore.";
export function createScoreQueue(storage) {
  const memory = new Map();
  function add(owner, mode, team, score) {
    const record = { owner, mode, team, score };
    const key = prefix + JSON.stringify([owner, mode, team, score]);
    try {
      storage().setItem(key, JSON.stringify(record));
      return true;
    } catch {
      memory.set(key, record);
      return false;
    }
  }
  function pending(owner) {
    const records = new Map(memory);
    try {
      const saved = storage();
      for (let i = 0; i < saved.length; i++) {
        const key = saved.key(i);
        if (!key?.startsWith(prefix)) continue;
        try { records.set(key, JSON.parse(saved.getItem(key))); } catch {}
      }
    } catch {}
    const groups = new Map();
    for (const [key, record] of records) {
      if (!record || record.owner !== owner || !Number.isSafeInteger(record.score)) continue;
      const group = JSON.stringify([owner, record.mode, record.team]);
      const best = groups.get(group);
      if (best) {
        best.keys.push(key);
        if (record.score > best.score) {
          best.score = record.score;
          best.highestKey = key;
        }
      } else groups.set(group, { ...record, keys: [key], highestKey: key });
    }
    return groups;
  }
  function remove(keys) {
    for (const key of keys) {
      memory.delete(key);
      try { storage().removeItem(key); } catch {}
    }
  }
  return { add, pending, remove };
}
