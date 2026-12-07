import { validateProfile } from '../config/profile.js';
import { buildPlan, ScanClock } from './scan.js';
import { SwitchInput } from './input.js';
import { Journal } from '../trace/journal.js';

export class Practice {
  constructor(profile, time) {
    this.profile = validateProfile(profile);
    this.plan = buildPlan(this.profile);
    this.scan = new ScanClock(this.plan, this.profile.dwell, time, {
      rootRounds: this.profile.rootRounds,
      branchRounds: this.profile.branchRounds,
    });
    this.input = new SwitchInput(this.profile);
    this.journal = new Journal(time);
    this.phase = 'running';
    this.targetIndex = 0;
    this.chosen = [];
    this.now = time;
    // 最近一次暂停原因与轮次到限明细，供界面说清原因。
    this.pauseReason = null;
    this.limitInfo = null;
    // 分支轮次到限自动退回后的即时提示。
    this.notice = '';
    this.note(time, 'start');
  }

  time(value) {
    this.now = Math.max(value, this.now);
    return this.now;
  }

  note(time, kind, detail = {}) {
    this.journal.append(time, kind, this.scan.cursor(time), detail);
  }

  tick(time) {
    time = this.time(time);
    if (this.phase !== 'running') return;
    const step = this.scan.advance(time);
    if (step) {
      this.note(time, 'advance', {
        ...step, first: step.first - this.journal.startTime,
      });
    }
    const limit = this.scan.takeLimit();
    if (limit) this.handleRoundLimit(time, limit);
  }

  handleRoundLimit(time, limit) {
    if (limit.layer === 'branch') {
      // 分支整轮用完：回到进入该分支时的根层位置，开启新的完整停留。
      const back = this.scan.leave(time);
      this.notice = '分支内已转满 ' + limit.cap + ' 轮（实际完成 ' + limit.used +
        ' 轮），已退回进入时的根层位置；再次主动进入该分支会重新计数。';
      this.note(time, 'round-limit', {
        layer: 'branch', rounds: limit.used, limit: limit.cap,
        branch: back?.id ?? null,
      });
      return;
    }
    // 根层整轮用完：没有更高层可退，暂停并记录明确原因。
    this.notice = '';
    const canceled = this.input.cancel(time);
    if (canceled) this.note(time, 'cancel', {reason: 'root-round-limit', ...canceled});
    this.scan.freeze(time);
    this.phase = 'paused';
    this.pauseReason = 'root-round-limit';
    this.limitInfo = limit;
    this.note(time, 'pause', {reason: 'root-round-limit', rounds: limit.used, limit: limit.cap});
  }

  keyDown(code, repeat, time) {
    if (this.phase !== 'running') return false;
    time = this.time(time);
    this.tick(time);
    // tick 可能因根层轮次到限而暂停，此时本次按下不再生效。
    if (this.phase !== 'running') return false;
    if (!this.input.press(code, repeat, time)) return false;
    this.notice = '';
    this.scan.freeze(time);
    this.note(time, 'down', {code});
    return true;
  }

  keyUp(code, time) {
    if (this.phase !== 'running') return false;
    time = this.time(time);
    const stroke = this.input.release(code, time);
    if (!stroke) return false;
    this.note(time, 'up', {code, ...stroke});
    if (stroke.kind === 'brief') {
      this.scan.resume(time);
      this.note(time, 'brief', stroke);
      return true;
    }
    if (stroke.kind === 'long') {
      const back = this.scan.leave(time);
      if (back) this.note(time, back.kind, {id: back.id});
      else this.pause(time, 'long-press');
      return true;
    }
    const action = this.scan.activate(time);
    if (action.kind === 'enter') {
      this.note(time, 'enter', {id: action.id});
    } else {
      const goal = this.profile.targets[this.targetIndex] ?? null;
      const match = action.id === goal;
      this.chosen.push({id: action.id, goal, match});
      if (match) this.targetIndex += 1;
      this.note(time, 'select', {id: action.id, goal, match});
    }
    return true;
  }

  pause(time, reason) {
    if (this.phase !== 'running') return;
    time = this.time(time);
    this.tick(time);
    // tick 内可能已按根层轮次上限完成暂停，避免重复记录原因。
    if (this.phase !== 'running') return;
    const canceled = this.input.cancel(time);
    if (canceled) this.note(time, 'cancel', {reason, ...canceled});
    this.scan.freeze(time);
    this.phase = 'paused';
    this.pauseReason = reason;
    this.limitInfo = null;
    this.note(time, 'pause', {reason});
  }

  resume(time) {
    if (this.phase !== 'paused') return;
    time = this.time(time);
    this.scan.resume(time);
    this.phase = 'running';
    this.note(time, 'resume');
  }

  stop(time) {
    if (this.phase === 'stopped') return;
    time = this.time(time);
    this.tick(time);
    const canceled = this.input.cancel(time);
    if (canceled) this.note(time, 'cancel', {reason: 'stop', ...canceled});
    this.scan.freeze(time);
    this.phase = 'stopped';
    this.note(time, 'stop');
  }

  summary() {
    return {
      phase: this.phase, targetIndex: this.targetIndex,
      targetCount: this.profile.targets.length, choices: [...this.chosen],
      pauseReason: this.pauseReason,
      rounds: {
        root: this.scan.rootRounds,
        branch: this.scan.branchRounds,
        rootLimit: this.profile.rootRounds || null,
        branchLimit: this.profile.branchRounds || null,
      },
    };
  }

  export() {
    return this.journal.report(this.profile, this.plan, this.summary());
  }
}
