import {beginRecord, MAX_PROFILES, profileKey, readRecord, SHELF_VERSION} from "./record.js";

export const LIBRARY_KEY = "switchscan.studio-library.v1";

export function emptyShelf() {
  return {schema: SHELF_VERSION, generation: 0, profiles: []};
}

export function readShelf(data) {
  if (data?.schema !== SHELF_VERSION) {
    throw new Error("方案架版本无效");
  }
  if (!Number.isSafeInteger(data.generation) || data.generation < 0) {
    throw new Error("方案架修订状态无效");
  }
  if (!Array.isArray(data.profiles) || data.profiles.length > MAX_PROFILES) {
    throw new Error("方案架的板面数量无效");
  }
  const profiles = data.profiles.map(readRecord);
  if (new Set(profiles.map(row => row.key)).size !== profiles.length) {
    throw new Error("方案架有重复的板面标识");
  }
  return {...emptyShelf(), generation: data.generation, profiles};
}

export function takeShelf(storage) {
  const raw = storage.getItem(LIBRARY_KEY);
  if (raw === null) {
    return emptyShelf();
  }
  try {
    return readShelf(JSON.parse(raw));
  } catch (error) {
    throw new Error("原方案架无法读取：" + error.message);
  }
}

export class StaleShelf extends Error {
  constructor() {
    super("另一个窗口已修改方案架，请重新读取后再保存。");
  }
}

export function storeShelf(storage, oldGeneration, profiles) {
  const current = takeShelf(storage);
  if (current.generation !== oldGeneration) {
    throw new StaleShelf();
  }
  const updated = readShelf({schema: SHELF_VERSION, generation: oldGeneration + 1, profiles});
  storage.setItem(LIBRARY_KEY, JSON.stringify(updated));
  return updated;
}

export function nextKey(profiles, random = crypto.randomUUID) {
  const known = new Set(profiles.map(row => row.key));
  for (let attempt = 0; attempt < 12; attempt++) {
    const key = "p-" + random.call(crypto).slice(0, 18);
    if (profileKey(key) && !known.has(key)) {
      return key;
    }
  }
  throw new Error("不能为新板面分配标识");
}

export function addProfile(shelf, profile, now, generate = nextKey) {
  ensureCapacity(shelf.profiles.length, 1);
  return beginRecord(generate(shelf.profiles), profile, now);
}

export function ensureCapacity(currentCount, desired) {
  if (currentCount + desired > MAX_PROFILES) {
    throw new Error("方案架已有 " + currentCount + " 套，只可保留 " + MAX_PROFILES + " 套");
  }
}

export function updateProfile(shelf, key, record) {
  const index = shelf.profiles.findIndex(row => row.key === key);
  if (index < 0) {
    throw new Error("原板面不在方案架中");
  }
  const next = shelf.profiles.slice();
  if (record === null) {
    next.splice(index, 1);
  } else {
    next[index] = record;
  }
  return next;
}

export function visibleProfiles(shelf, query, sort) {
  const normalized = query.trim().toLocaleLowerCase();
  const profiles = shelf.profiles.filter(row => {
    if (!normalized) {
      return true;
    }
    const values = [
      row.profile.name, row.briefing.title,
      ...row.profile.items.flatMap(item => [item.label, item.group]),
    ];
    return values.some(value => value.toLocaleLowerCase().includes(normalized));
  });
  const compareName = (a, b) => a.profile.name.localeCompare(b.profile.name, "zh-CN") || a.key.localeCompare(b.key);
  return profiles.sort(sort === "name" ? compareName :
    (a, b) => b.modified.localeCompare(a.modified) || compareName(a, b));
}

