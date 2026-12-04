// Heavy packages are loaded on first use instead of at startup.
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

// Stands in for an exported function/class/object until first use.
export function lazyValue(load) {
  let value;
  const real = () => (value ??= load());
  const proxy = new Proxy(function lazyValue() {}, {
    apply: (_, thisArg, args) => Reflect.apply(real(), thisArg, args),
    construct: (_, args, newTarget) => Reflect.construct(real(), args, newTarget === proxy ? real() : newTarget),
    get: (_, key) => Reflect.get(real(), key),
    set: (_, key, v) => Reflect.set(real(), key, v),
    has: (_, key) => Reflect.has(real(), key),
  });
  return proxy;
}

export const sharp = lazyValue(() => require("sharp"));
export const pako = lazyValue(() => require("pako"));
