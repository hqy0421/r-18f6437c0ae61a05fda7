import { validateProfile } from '../config/profile.js';
import { buildPlan, ScanClock } from './scan.js';
import { SwitchInput } from './input.js';
import { Journal } from '../trace/journal.js';

export class Practice {
  constructor(profile, time) {
    this.profile = validateProfile(profile);
    this.plan = buildPlan(this.profile);
    this.scan = new ScanClock(this.plan, this.profile.dwell, time);
    this.input = new SwitchInput(this.profile);
    this.journal = new Journal(time);
    this.phase = 'running';
    this.targetIndex = 0;
    this.chosen = [];
    this.now = time;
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
  }

  keyDown(code, repeat, time) {
    if (this.phase !== 'running') return false;
    time = this.time(time);
    this.tick(time);
    if (!this.input.press(code, repeat, time)) return false;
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
    const canceled = this.input.cancel(time);
    if (canceled) this.note(time, 'cancel', {reason, ...canceled});
    this.scan.freeze(time);
    this.phase = 'paused';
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
    };
  }

  export() {
    return this.journal.report(this.profile, this.plan, this.summary());
  }
}
