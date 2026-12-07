export const EVENT_LABELS = {
  start: '开始', advance: '节拍推进', down: '按下', up: '释放', brief: '过短，忽略',
  cancel: '取消按压', enter: '进入', select: '选择', back: '退层', 'round-limit': '轮次上限',
  pause: '暂停', resume: '继续', stop: '结束',
};

export class Journal {
  constructor(startTime) {
    this.startTime = startTime;
    this.events = [];
  }

  append(time, kind, cursor, detail = {}) {
    const event = {
      seq: this.events.length + 1,
      at: time - this.startTime,
      kind,
      cursor,
      detail,
    };
    this.events.push(event);
    return event;
  }

  report(profile, plan, summary) {
    return structuredClone({
      format: 'switchscan-trace', version: 1, profile,
      plan: plan.map(branch => ({
        id: branch.id, label: branch.label, items: branch.items.map(item => item.id),
      })),
      summary, events: this.events,
    });
  }
}
