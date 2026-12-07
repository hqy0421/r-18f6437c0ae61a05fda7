export const STORAGE_KEY = 'switchscan.profile.v1';
export const KEY_CODES = ['Space', 'Enter', 'KeyJ', 'KeyK'];
export const MAX_ITEMS = 24;
export const MAX_ROUNDS = 99;

// 轮次上限的规范字段名；其余别名仅为兼容旧草稿/外部方案包中的写法。
const ROOT_ROUND_KEYS = ['rootRounds', 'rootRoundLimit', 'rootMaxRounds', 'maxRootRounds', 'rootRoundCap'];
const BRANCH_ROUND_KEYS = ['branchRounds', 'branchRoundLimit', 'branchMaxRounds', 'maxBranchRounds', 'branchRoundCap'];

function roundLimit(value, field) {
  if (value === undefined || value === null || value === '') return 0;
  if (!Number.isInteger(value) || value < 0 || value > MAX_ROUNDS) {
    throw new Error(field + '须为 0–' + MAX_ROUNDS + ' 的整数（0 表示不限轮次）');
  }
  return value;
}

function pickRoundLimit(profile, keys, field) {
  for (const key of keys) {
    if (profile[key] !== undefined && profile[key] !== null && profile[key] !== '') {
      return roundLimit(profile[key], field);
    }
  }
  return 0;
}

function label(value, field, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new Error(field + '须为 1–' + max + ' 个字符');
  }
  return value.trim();
}

function bounded(value, field, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(field + '须为 ' + min + '–' + max + ' 的整数');
  }
  return value;
}

export function validateProfile(value) {
  if (value?.version !== 1) throw new Error('无法读取此方案版本');
  const name = label(value.name, '方案名称', 40);
  if (!['rows', 'groups'].includes(value.mode)) throw new Error('未知的扫描方式');
  if (!KEY_CODES.includes(value.key)) throw new Error('未知的开关键');
  const dwell = bounded(value.dwell, '停留时间', 200, 5000);
  const minHold = bounded(value.minHold, '最短按压', 0, 900);
  const longHold = bounded(value.longHold, '长按阈值', minHold + 1, 4000);
  const rootRounds = pickRoundLimit(value, ROOT_ROUND_KEYS, '根层轮转上限');
  const branchRounds = pickRoundLimit(value, BRANCH_ROUND_KEYS, '分支内轮转上限');
  if (!Array.isArray(value.items) || value.items.length < 1 || value.items.length > MAX_ITEMS) {
    throw new Error('板面须有 1–' + MAX_ITEMS + ' 个项目');
  }
  const ids = new Set();
  const coordinates = new Set();
  const items = value.items.map(item => {
    const id = item?.id;
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(id) || ids.has(id)) {
      throw new Error('项目标识无效或重复');
    }
    ids.add(id);
    const title = label(item.label, '项目名称', 24);
    const row = bounded(item.row, '行', 1, 8);
    const col = bounded(item.col, '列', 1, 8);
    const position = row + ':' + col;
    if (coordinates.has(position)) throw new Error('行 ' + row + ' 列 ' + col + ' 有重叠项目');
    coordinates.add(position);
    return {id, label: title, row, col, group: label(item.group, '组名', 24)};
  });
  if (!Array.isArray(value.targets) || value.targets.some(id => !ids.has(id))) {
    throw new Error('练习目标须指向板面中的项目');
  }
  return {version: 1, name, mode: value.mode, key: value.key, dwell, minHold, longHold,
    rootRounds, branchRounds, items, targets: [...value.targets]};
}

export function loadProfile(storage, fallback) {
  try {
    const saved = storage.getItem(STORAGE_KEY);
    if (saved !== null) return {profile: validateProfile(JSON.parse(saved)), warning: ''};
  } catch {
    return {profile: validateProfile(fallback), warning: '本机方案无法读取，已打开示例。'};
  }
  return {profile: validateProfile(fallback), warning: ''};
}

export function saveProfile(storage, draft) {
  const profile = validateProfile(draft);
  storage.setItem(STORAGE_KEY, JSON.stringify(profile));
  return profile;
}
