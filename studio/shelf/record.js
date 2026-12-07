import {validateProfile} from "../../src/profile.js";

export const SHELF_VERSION = 1;
export const MAX_PROFILES = 48;
export const MAX_WEIGHT = 50;
export const MAX_NOTES = 480;
export const MAX_PROMPTS = 18;

export function profileKey(key) {
  return typeof key === "string" && /^[a-z][a-z0-9-]{1,39}$/.test(key);
}

export function caption(value, max, label, optional = false) {
  if (typeof value !== "string") {
    throw new Error(label + "必须填写文字");
  }
  const text = value.trim();
  if ((!optional && !text) || Array.from(text).length > max) {
    throw new Error(label + "最多 " + max + " 个字");
  }
  return text;
}

function timestamp(value, label) {
  if (typeof value !== "string") {
    throw new Error(label + "格式无效");
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.toISOString() !== value) {
    throw new Error(label + "格式无效");
  }
  return value;
}

function verifyItems(items, records, read, name) {
  if (!Array.isArray(records) || records.length > items.length) {
    throw new Error(name + "的项目数无效");
  }
  const allowed = new Set(items.map(item => item.id));
  const used = new Set();
  return records.map(record => {
    if (!allowed.has(record?.id) || used.has(record.id)) {
      throw new Error(name + "里有不存在或重复的项目");
    }
    used.add(record.id);
    return read(record);
  });
}

export function weightRecords(profile, rows) {
  return verifyItems(profile.items, rows, row => {
    const weight = row.weight;
    if (!Number.isInteger(weight) || weight < 0 || weight > MAX_WEIGHT) {
      throw new Error("项目频度需填写 0 至 " + MAX_WEIGHT + " 的整数");
    }
    return {id: row.id, weight};
  }, "项目频度");
}

export function readBriefing(profile, input) {
  const notes = caption(input?.notes, MAX_NOTES, "练习说明", true);
  const title = caption(input?.title, 54, "讲义标题");
  if (!Array.isArray(input?.prompts) || input.prompts.length > MAX_PROMPTS) {
    throw new Error("讲义最多 " + MAX_PROMPTS + " 条口令");
  }
  const available = new Set(profile.items.map(item => item.id));
  const prompts = input.prompts.map(row => {
    if (!available.has(row?.id)) {
      throw new Error("讲义口令指向不存在的板面项目");
    }
    return {id: row.id, text: caption(row.text, 96, "口令")};
  });
  return {title, notes, prompts};
}

export function readRecord(input) {
  if (!profileKey(input?.key)) {
    throw new Error("板面标识无效");
  }
  const profile = validateProfile(input.profile);
  const created = timestamp(input.created, "加入时间");
  const modified = timestamp(input.modified, "更新时间");
  if (created > modified) {
    throw new Error("更新时间早于加入时间");
  }
  const briefing = readBriefing(profile, input.briefing);
  return {
    key: input.key,
    created,
    modified,
    profile,
    weights: weightRecords(profile, input.weights),
    briefing,
  };
}

export function beginRecord(key, input, now) {
  const profile = validateProfile(input);
  const date = now.toISOString();
  return readRecord({
    key, created: date, modified: date, profile, weights: [],
    briefing: {title: profile.name + " · 练习单", notes: "", prompts: []},
  });
}

export function replaceRecordProfile(record, input, now) {
  const profile = validateProfile(input);
  const ids = new Set(profile.items.map(item => item.id));
  return shapeRecord(record, {
    profile,
    weights: record.weights.filter(weight => ids.has(weight.id)),
    briefing: {
      ...record.briefing,
      prompts: record.briefing.prompts.filter(prompt => ids.has(prompt.id)),
    },
  }, now);
}

export function shapeRecord(record, patch, now) {
  const modified = now.toISOString();
  if (modified < record.modified) {
    throw new Error("系统时间早于板面最近修改时间");
  }
  return readRecord({...record, ...patch, modified});
}

