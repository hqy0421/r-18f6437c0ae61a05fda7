import {matchingScenario} from "../plan/budget.js";
import {checkGrid, orientedNeighbors} from "../plan/grid.js";
import {groupReference} from "../handout/material.js";

export function millis(number) {
  if (number === null) {
    return "—";
  }
  const seconds = number / 1000;
  return seconds.toLocaleString("zh-CN", {maximumFractionDigits: 3}) + " 秒";
}

export function suggestedHold(profile) {
  return Math.max(profile.minHold, Math.min(200, profile.longHold - 1));
}

export class PlanningSession {
  constructor(record) {
    this.record = record;
    this.hold = suggestedHold(record.profile);
    this.layout = checkGrid(record.profile);
    this.groupByItem = groupReference(record.profile);
    this.focus = record.profile.items[0].id;
    this.weights = new Map(record.weights.map(row => [row.id, row.weight]));
  }

  setHold(value) {
    const {minHold, longHold} = this.record.profile;
    if (!Number.isInteger(value) || value < minHold || value >= longHold) {
      throw new Error("请填写短按范围内的整毫秒");
    }
    this.hold = value;
  }

  setFocus(id) {
    if (this.groupByItem.has(id)) {
      this.focus = id;
    }
  }

  setWeight(id, value) {
    if (!this.groupByItem.has(id) || !Number.isInteger(value) || value < 0 || value > 50) {
      throw new Error("项目频度须为 0 至 50 的整数");
    }
    this.weights.set(id, value);
  }

  weightRows() {
    return [...this.weights].map(([id, weight]) => ({id, weight}));
  }

  results() {
    return matchingScenario(this.record.profile, this.weightRows(), this.hold);
  }

  focusedCell() {
    const item = this.record.profile.items.find(row => row.id === this.focus);
    if (!item) return null;
    return {
      item,
      group: this.groupByItem.get(item.id),
      neighbors: orientedNeighbors(this.layout.grid, item.row, item.col),
    };
  }
}

