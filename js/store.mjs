// Holds the plan, its undo history, and the copy saved in this browser.
import { readPlan } from './files.mjs';

const KEY = 'seating-plan';
const LIMIT = 100;

export function createStore({ storage, onChange = () => {}, onSaveError = () => {} }) {
  let plan = null;
  let past = [];
  let future = [];

  const save = () => {
    try {
      storage.setItem(KEY, JSON.stringify(plan));
      return true;
    } catch (error) {
      onSaveError(error);
      return false;
    }
  };
  const set = (next) => {
    plan = next;
    save();
    onChange();
  };

  return {
    get plan() { return plan; },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },

    // Runs `change` on a copy of the plan and makes the copy current. Does
    // nothing if the plan comes out the same.
    update(change) {
      const next = structuredClone(plan);
      const result = change(next);
      if (JSON.stringify(next) === JSON.stringify(plan)) return result;
      past = [...past, plan].slice(-LIMIT);
      future = [];
      set(next);
      return result;
    },
    replace(next) {
      if (plan) past = [...past, plan].slice(-LIMIT);
      future = [];
      set(next);
    },
    undo() {
      if (!past.length) return;
      future.push(plan);
      set(past.pop());
    },
    redo() {
      if (!future.length) return;
      past.push(plan);
      set(future.pop());
    },
    // Loads the saved copy. Returns false if there isn't a usable one.
    load() {
      let text = null;
      try {
        text = storage.getItem(KEY);
      } catch {
        return false;
      }
      if (!text) return false;
      try {
        plan = readPlan(text);
      } catch {
        // Keep the unreadable copy, so the next save doesn't destroy it.
        try { storage.setItem(`${KEY}-unreadable`, text); } catch { /* storage is full */ }
        return false;
      }
      past = [];
      future = [];
      onChange();
      return true;
    },
    key: KEY,
  };
}
