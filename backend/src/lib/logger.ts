// Tiny timestamped logger. Each process passes its own tag (api / worker).
let tag = 'app';

export function setLogTag(t: string): void {
  tag = t;
}

const stamp = () => new Date().toISOString().slice(11, 23);

export const log = {
  info: (...args: unknown[]) => console.log(`${stamp()} [${tag}]`, ...args),
  warn: (...args: unknown[]) => console.warn(`${stamp()} [${tag}] WARN`, ...args),
  error: (...args: unknown[]) => console.error(`${stamp()} [${tag}] ERROR`, ...args),
};
