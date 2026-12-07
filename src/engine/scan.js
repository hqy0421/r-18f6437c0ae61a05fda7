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

export class ScanClock {
  constructor(plan, dwell, time) {
    this.plan = plan;
    this.dwell = dwell;
    this.branch = null;
    this.index = 0;
    this.deadline = time + dwell;
    this.remaining = null;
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

  advance(time) {
    if (this.remaining !== null || time < this.deadline) return null;
    const from = this.current().id;
    const first = this.deadline;
    const steps = Math.floor((time - first) / this.dwell) + 1;
    const size = this.branch === null ? this.plan.length : this.plan[this.branch].items.length;
    this.index = (this.index + steps) % size;
    this.deadline += steps * this.dwell;
    return {from, to: this.current().id, first, steps};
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
      this.rearm(time);
      return {kind: 'enter', id: previous.id};
    }
    this.index = this.branch;
    this.branch = null;
    this.rearm(time);
    return {kind: 'select', id: previous.id};
  }

  leave(time) {
    if (this.branch === null) return null;
    const id = this.plan[this.branch].id;
    this.index = this.branch;
    this.branch = null;
    this.rearm(time);
    return {kind: 'back', id};
  }

  rearm(time) {
    this.remaining = null;
    this.deadline = time + this.dwell;
  }
}
