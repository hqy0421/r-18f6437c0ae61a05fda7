export function buildPlan(profile) {
  const buckets = new Map();
  const byPosition = [...profile.items].sort((a, b) => a.row - b.row || a.col - b.col);
  for (const item of byPosition) {
    const key = profile.mode === 'rows' ? String(item.row) : item.group;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(item);
  }
  return Array.from(buckets, ([key, items]) => ({
    id: profile.mode + ':' + key,
    label: profile.mode === 'rows' ? '第 ' + key + ' 行' : key,
    items,
  }));
}

const ROOT_ROUND_KEYS = ['rootRounds', 'rootRoundLimit', 'rootMaxRounds', 'maxRootRounds', 'rootRoundCap'];
const BRANCH_ROUND_KEYS = ['branchRounds', 'branchRoundLimit', 'branchMaxRounds', 'maxBranchRounds', 'branchRoundCap'];

function roundCap(limits, keys) {
  for (const key of keys) {
    const value = limits?.[key];
    if (Number.isInteger(value) && value > 0) return value;
  }
  return Infinity;
}

export class ScanClock {
  constructor(plan, dwell, time, limits = {}) {
    this.plan = plan;
    this.dwell = dwell;
    this.branch = null;
    this.index = 0;
    this.deadline = time + dwell;
    this.remaining = null;
    // 0 / 缺省表示不限轮次。
    this.rootLimit = roundCap(limits, ROOT_ROUND_KEYS);
    this.branchLimit = roundCap(limits, BRANCH_ROUND_KEYS);
    // 各层已完成的整轮数；分支计数在每次主动进入时清零。
    this.rootRounds = 0;
    this.branchRounds = 0;
    // 待 Practice 取走的到限信号：{layer, used, cap}。
    this.limit = null;
  }

  current() {
    const branch = this.plan[this.branch ?? this.index];
    return this.branch === null
      ? {kind: 'branch', id: branch.id, ids: branch.items.map(item => item.id)}
      : {kind: 'item', id: branch.items[this.index].id, ids: [branch.items[this.index].id]};
  }

  cursor(time) {
    return {
      branch: this.branch === null ? null : this.plan[this.branch].id,
      ...this.current(),
      remaining: this.remaining ?? Math.max(0, this.deadline - time),
    };
  }

  get roundsUsed() {
    return this.branch === null ? this.rootRounds : this.branchRounds;
  }

  get roundLimit() {
    return this.branch === null ? this.rootLimit : this.branchLimit;
  }

  advance(time) {
    if (this.remaining !== null || time < this.deadline) return null;
    const from = this.current().id;
    const first = this.deadline;
    const steps = Math.floor((time - first) / this.dwell) + 1;
    const size = this.branch === null ? this.plan.length : this.plan[this.branch].items.length;
    const total = this.index + steps;
    // 每跨过一次末位回到首位，即完成一整轮；后台迟到可一次跨过数轮。
    const completedRounds = Math.floor(total / size);
    this.index = total % size;
    this.deadline += steps * this.dwell;
    if (completedRounds > 0) this.recordRounds(completedRounds);
    return {from, to: this.current().id, first, steps};
  }

  recordRounds(rounds) {
    if (this.branch === null) {
      this.rootRounds += rounds;
      if (Number.isFinite(this.rootLimit) && this.rootRounds >= this.rootLimit) {
        this.limit = {layer: 'root', used: this.rootRounds, cap: this.rootLimit};
      }
    } else {
      this.branchRounds += rounds;
      if (Number.isFinite(this.branchLimit) && this.branchRounds >= this.branchLimit) {
        this.limit = {layer: 'branch', used: this.branchRounds, cap: this.branchLimit};
      }
    }
  }

  takeLimit() {
    const limit = this.limit;
    this.limit = null;
    return limit;
  }

  freeze(time) {
    this.remaining ??= Math.max(0, this.deadline - time);
  }

  resume(time) {
    if (this.remaining === null) return;
    this.deadline = time + this.remaining;
    this.remaining = null;
  }

  activate(time) {
    const previous = this.current();
    if (this.branch === null) {
      this.branch = this.index;
      this.index = 0;
      // 重新主动进入分支：本轮计数按这次进入重新开始。
      this.branchRounds = 0;
      this.limit = null;
      this.rearm(time);
      return {kind: 'enter', id: previous.id};
    }
    this.index = this.branch;
    this.branch = null;
    this.branchRounds = 0;
    this.limit = null;
    this.rearm(time);
    return {kind: 'select', id: previous.id};
  }

  leave(time) {
    if (this.branch === null) return null;
    const id = this.plan[this.branch].id;
    this.index = this.branch;
    this.branch = null;
    this.branchRounds = 0;
    this.limit = null;
    this.rearm(time);
    return {kind: 'back', id};
  }

  rearm(time) {
    this.remaining = null;
    this.deadline = time + this.dwell;
  }
}
