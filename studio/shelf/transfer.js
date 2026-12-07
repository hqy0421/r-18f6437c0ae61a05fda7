import {validateProfile} from "../../src/profile.js";
import {addProfile, ensureCapacity, nextKey} from "./library.js";
import {MAX_PROFILES, readRecord} from "./record.js";

export const TRANSFER_FORMAT = "switchscan-shelf";
export const MAX_TRANSFER_BYTES = 512 * 1024;

function transferRows(content) {
  if (content?.version === 1 && Array.isArray(content.items)) {
    const old = validateProfile(content);
    return [{profile: old, key: null}];
  }
  if (content?.format !== TRANSFER_FORMAT || content.version !== 1 ||
      !Array.isArray(content.profiles) || content.profiles.length < 1 ||
      content.profiles.length > MAX_PROFILES) {
    throw new Error("请选择已有板面 JSON 或 SwitchScan 方案包");
  }
  const rows = content.profiles.map(readRecord);
  if (new Set(rows.map(row => row.key)).size !== rows.length) {
    throw new Error("方案包里有重复的板面标识");
  }
  return rows;
}

export function readTransfer(text) {
  const size = new TextEncoder().encode(text).length;
  if (size > MAX_TRANSFER_BYTES) {
    throw new Error("方案包不能超过 512 KiB");
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("文件不是完整的 JSON");
  }
  return transferRows(data);
}

export function inspectTransfer(shelf, rows) {
  const known = new Map(shelf.profiles.map(item => [item.key, item]));
  return rows.map(row => {
    const existing = known.get(row.key);
    if (!existing) {
      return {row, kind: "new"};
    }
    return {row, kind: JSON.stringify(row) === JSON.stringify(existing) ? "same" : "conflict", existing};
  });
}

export function importTransfer(shelf, rows, choice, now, generate = nextKey) {
  if (choice !== "new-only" && choice !== "fork") {
    throw new Error("请选择导入冲突的处理方式");
  }
  const shown = inspectTransfer(shelf, rows)
    .filter(item => item.kind === "new" || (item.kind === "conflict" && choice === "fork"));
  ensureCapacity(shelf.profiles.length, shown.length);
  const profiles = shelf.profiles.slice();
  const reserved = rows.filter(row => row.key).map(row => ({key: row.key}));
  const names = [];
  const importedKeys = [];
  for (const entry of shown) {
    const row = entry.row;
    let record;
    const produceKey = existing => generate(existing.concat(reserved));
    if (row.key === null) {
      record = addProfile({...shelf, profiles}, row.profile, now, produceKey);
    } else if (entry.kind === "conflict") {
      record = {...row, key: produceKey(profiles)};
    } else {
      record = row;
    }
    profiles.push(record);
    names.push(record.profile.name);
    importedKeys.push(record.key);
  }
  return {profiles, names, importedKeys};
}

export function transferFile(profiles) {
  if (profiles.length < 1 || profiles.length > MAX_PROFILES) {
    throw new Error("请选择要导出的板面");
  }
  const data = {format: TRANSFER_FORMAT, version: 1, profiles: profiles.map(readRecord)};
  const bytes = JSON.stringify(data, null, 2) + "\n";
  if (new TextEncoder().encode(bytes).length > MAX_TRANSFER_BYTES) {
    throw new Error("这些板面合计超过 512 KiB，请分开导出。");
  }
  return bytes;
}

