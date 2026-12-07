export class SwitchInput {
  constructor({key, minHold, longHold}) {
    this.key = key;
    this.minHold = minHold;
    this.longHold = longHold;
    this.downAt = null;
  }

  press(code, repeat, time) {
    if (code !== this.key || repeat || this.downAt !== null) return false;
    this.downAt = time;
    return true;
  }

  release(code, time) {
    if (code !== this.key || this.downAt === null) return null;
    const duration = time - this.downAt;
    this.downAt = null;
    const kind = duration >= this.longHold ? 'long' : duration >= this.minHold ? 'short' : 'brief';
    return {kind, duration};
  }

  cancel(time) {
    if (this.downAt === null) return null;
    const duration = time - this.downAt;
    this.downAt = null;
    return {duration};
  }
}
