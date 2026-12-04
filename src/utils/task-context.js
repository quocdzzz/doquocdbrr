import { AsyncLocalStorage } from "node:async_hooks";

const tasks = new AsyncLocalStorage();
export const getTaskContext = () => tasks.getStore();
export const getTaskSignal = () => tasks.getStore()?.signal;
export const runWithTaskContext = (context, action) => tasks.run(context, action);
export function assertTaskActive() {
  getTaskSignal()?.throwIfAborted();
}
