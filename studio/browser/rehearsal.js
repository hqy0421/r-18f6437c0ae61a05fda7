import {rehearseGoals} from "../plan/rehearsal.js";
import {download, node, properties, tableBox} from "./dom.js";
import {millis} from "../workshop/planning.js";

function timingRow(row) {
  return [
    row.number,
    row.label,
    row.branch,
    millis(row.enter),
    millis(row.hit),
    millis(row.finish),
    row.actual === row.goal ? "已选到目标" : (row.actual ?? "没有选择"),
    row.result === "agree" ? "与估算一致" : millis(row.expected) + "（预计）",
  ];
}

export class RehearsalView {
  constructor(root, notify) {
    this.output = root.querySelector("#rehearsal-steps");
    this.replay = root.querySelector("#rehearse");
    this.download = root.querySelector("#save-rehearsal");
    this.details = root.querySelector("#rehearsal");
    this.notify = notify;
    this.result = null;
    this.replay.addEventListener("click", () => this.run());
    this.download.addEventListener("click", () => this.export());
  }

  connect(session) {
    if (this.session !== session || this.assumedHold !== session.hold) {
      this.session = session;
      this.assumedHold = session.hold;
      this.clear();
    }
  }

  clear() {
    this.result = null;
    this.download.disabled = true;
    this.output.replaceChildren(node("p", "尚未试按当前板面。", "empty"));
  }

  run() {
    if (!this.session) return;
    try {
      const {record, hold} = this.session;
      this.result = rehearseGoals(record.profile, hold);
      this.render();
      this.details.open = true;
      if (this.result.failure) {
        this.notify(this.result.failure, true);
      } else if (!this.result.targetCount) {
        this.notify("当前板面没有设置练习目标");
      } else {
        this.notify("原生练习器的试按结果已生成");
      }
    } catch (error) {
      this.clear();
      this.notify(error.message, true);
    }
  }

  render() {
    const result = this.result;
    const marker = result.complete ? (result.targetCount ? "全部到达" : "无目标") : "在首处分歧后停止";
    const overview = properties([
      ["结果", marker],
      ["处理目标", result.rows.length + " / " + result.targetCount],
      ["练习器时间", millis(result.elapsed)],
      ["模拟单次按压", millis(this.session.hold)],
    ]);
    const rows = tableBox(["目标序号", "项目", "分支", "进组按下", "选项按下", "完成", "实际选择", "时间核对"],
      result.rows.map(timingRow), "原生试按步骤", "没有可列出的试按步骤。");
    this.output.replaceChildren(overview, rows);
    if (result.failure) {
      this.output.prepend(node("p", result.failure, "status error"));
    }
    this.download.disabled = result.rows.length === 0 && !result.failure;
  }

  export() {
    if (!this.result) return;
    const record = this.session.record;
    const contents = JSON.stringify({
      kind: "switchscan-planning-rehearsal",
      format: 1,
      assumedHold: this.session.hold,
      ...this.result,
    }, null, 2) + "\n";
    download(contents, "application/json", record.key + "-rehearsal.json");
  }
}

