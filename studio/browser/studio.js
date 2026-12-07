import {LIBRARY_KEY} from "../shelf/library.js";
import {StudioState} from "../workshop/state.js";
import {BriefingView} from "./briefing.js";
import {PlanningView} from "./planning.js";
import {ShelfView} from "./shelf.js";

const $ = id => document.getElementById(id);
const nav = [...$("navigation").querySelectorAll("[data-page]")];
const panels = [...document.querySelectorAll("[data-view]")];

function notify(message, error = false) {
  const status = $("status");
  status.textContent = message;
  status.classList.toggle("error", error);
}

function switchTab(id) {
  for (const panel of panels) panel.hidden = panel.id !== id;
  for (const tab of nav) {
    if (tab.dataset.page === id) {
      tab.setAttribute("aria-current", "page");
    } else {
      tab.removeAttribute("aria-current");
    }
  }
}

async function start() {
  let runtime;
  try {
    const response = await fetch("/samples/desk.json");
    if (!response.ok) throw new Error("读取示例失败");
    runtime = new StudioState(localStorage, await response.json());
    runtime.refresh();
  } catch (error) {
    notify(error.message, true);
    return;
  }
  const shelf = new ShelfView(runtime, $("shelf"), notify, render);
  const planning = new PlanningView($("plan"), notify, async (key, generation, weights) => {
    const record = await runtime.saveWeights(key, generation, weights);
    render(runtime.current === key ? "plan" : undefined);
    return {record, generation: runtime.shelf.generation};
  });
  const briefing = new BriefingView($("handout"), notify, async (key, generation, values) => {
    const record = await runtime.saveBriefing(key, generation, values);
    render(runtime.current === key ? "handout" : undefined);
    return {record, generation: runtime.shelf.generation};
  });

  function render(skip) {
    const row = runtime.selected();
    shelf.render();
    for (const tab of nav) {
      tab.disabled = tab.dataset.page !== "shelf" && !row;
    }
    if (skip !== "plan") {
      planning.load(row, runtime.shelf.generation);
    }
    if (skip !== "handout") {
      briefing.load(row, runtime.shelf.generation);
    }
    if (!row) switchTab("shelf");
  }

  for (const tab of nav) {
    tab.addEventListener("click", () => {
      switchTab(tab.dataset.page);
      notify("");
    });
  }
  addEventListener("storage", event => {
    if (event.key === LIBRARY_KEY) {
      notify("另一个窗口已调整方案架。保存前请先切到方案架刷新。", true);
    }
  });
  switchTab("shelf");
  render();
  if (runtime.warning) notify(runtime.warning, true);
}

start();

