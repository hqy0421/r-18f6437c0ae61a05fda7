import {loadProfile, saveProfile, validateProfile} from "../../src/profile.js";
import {
  addProfile, emptyShelf, LIBRARY_KEY, StaleShelf, storeShelf, takeShelf, updateProfile,
} from "../shelf/library.js";
import {readBriefing, replaceRecordProfile, shapeRecord, weightRecords} from "../shelf/record.js";
import {importTransfer, inspectTransfer} from "../shelf/transfer.js";

export class StudioState {
  constructor(storage, fallback, now = () => new Date()) {
    this.storage = storage;
    this.example = validateProfile(fallback);
    this.now = now;
    this.current = "";
    this.warning = "";
    this.shelf = this.openShelf();
  }

  openShelf() {
    try {
      const result = takeShelf(this.storage);
      this.warning = "";
      return result;
    } catch (error) {
      this.warning = error.message;
      return emptyShelf();
    }
  }

  refresh() {
    this.shelf = this.openShelf();
    if (!this.selected()) {
      this.current = this.shelf.profiles[0]?.key ?? "";
    }
    return this.selected();
  }

  select(key) {
    if (!this.shelf.profiles.some(row => row.key === key)) {
      throw new Error("找不到选中的板面");
    }
    this.current = key;
    return this.selected();
  }

  selected() {
    return this.shelf.profiles.find(row => row.key === this.current);
  }

  requireSelected() {
    const entry = this.selected();
    if (!entry) {
      throw new Error("请先打开一个板面");
    }
    return entry;
  }

  async apply(operation, expected = this.shelf.generation) {
    const perform = () => {
      if (this.warning) {
        throw new Error(this.warning);
      }
      const disk = takeShelf(this.storage);
      if (expected !== disk.generation || expected !== this.shelf.generation) {
        throw new StaleShelf();
      }
      const {profiles, current, value} = operation();
      if (profiles) {
        this.shelf = storeShelf(this.storage, expected, profiles);
      }
      if (current !== undefined) {
        this.current = current;
      }
      return value;
    };
    if (typeof window !== "undefined" && window.navigator.locks) {
      return navigator.locks.request(LIBRARY_KEY, perform);
    }
    return perform();
  }

  currentPractice() {
    return loadProfile(this.storage, this.example);
  }

  async capture({name, useExample}) {
    const source = useExample ? this.example : this.currentPractice().profile;
    return this.apply(() => {
      const record = addProfile(this.shelf, {...source, name}, this.now());
      return {profiles: [...this.shelf.profiles, record], current: record.key, value: record};
    });
  }

  async takeProfileFromTrainer(key, expected) {
    const {profile, warning} = this.currentPractice();
    if (warning) throw new Error(warning);
    return this.edit(key, expected, record => replaceRecordProfile(record, profile, this.now()));
  }

  async edit(key, expected, update) {
    return this.apply(() => {
      const original = this.shelf.profiles.find(row => row.key === key);
      if (!original) {
        throw new Error("板面已经移除");
      }
      const next = update(original);
      return {profiles: updateProfile(this.shelf, key, next), value: next};
    }, expected);
  }

  async saveWeights(key, expected, inputs) {
    return this.edit(key, expected, record => {
      const weights = weightRecords(record.profile, inputs).filter(item => item.weight > 0);
      return shapeRecord(record, {weights}, this.now());
    });
  }

  async saveBriefing(key, expected, briefing) {
    return this.edit(key, expected, record => {
      return shapeRecord(record, {briefing: readBriefing(record.profile, briefing)}, this.now());
    });
  }

  async remove(key, expected) {
    return this.apply(() => {
      const profiles = updateProfile(this.shelf, key, null);
      return {profiles, current: profiles[0]?.key ?? ""};
    }, expected);
  }

  activate() {
    return saveProfile(this.storage, this.requireSelected().profile);
  }

  preview(rows) {
    return inspectTransfer(this.shelf, rows);
  }

  async receive(rows, choice, expected) {
    return this.apply(() => {
      const result = importTransfer(this.shelf, rows, choice, this.now());
      return {
        profiles: result.names.length ? result.profiles : null,
        current: result.importedKeys[0] ?? this.current,
        value: result.names,
      };
    }, expected);
  }
}

