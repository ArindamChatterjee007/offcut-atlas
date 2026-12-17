// GitHub Pages: one isolated Python worker per tab. No workshop data is posted.
export const browserDemo = true;
const worker = new Worker(new URL("./worker.js", import.meta.url), {type: "module"});
const pending = new Map();
let sequence = 0;
let failure;

worker.onmessage = ({data: {id, result, error}}) => {
  const {resolve, reject} = pending.get(id);
  pending.delete(id);
  if (error) reject(new Error(error));
  else resolve(result);
};
worker.onerror = () => {
  failure = new Error("The browser engine could not start. Reload this page or use the local Python app.");
  for (const {reject} of pending.values()) reject(failure);
  pending.clear();
};

export function api(path, data = {}) {
  if (failure) return Promise.reject(failure);
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, {resolve, reject});
    worker.postMessage({id, path, data});
  });
}
