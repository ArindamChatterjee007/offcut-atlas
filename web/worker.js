const runtime = "https://cdn.jsdelivr.net/pyodide/v0.29.3/full/";

async function start() {
  const {loadPyodide} = await import(runtime + "pyodide.mjs");
  const python = await loadPyodide({indexURL: runtime});
  await python.loadPackage("sqlite3");
  const files = ["cutting.py", "workshop.py", "schema.sql", "reports.py", "demo.py"];
  await Promise.all(files.map(async name => {
    const response = await fetch(new URL(`../${name}`, import.meta.url));
    if (!response.ok) throw new Error(`Cannot load ${name}: ${response.status}`);
    python.FS.writeFile(name, await response.text());
  }));
  return python.runPython("from demo import browser_desk\nbrowser_desk()");
}

let ready;
self.onmessage = async ({data: {id, path, data}}) => {
  try {
    ready ??= start();
    const dispatch = await ready;
    const result = JSON.parse(dispatch(path, JSON.stringify(data)));
    self.postMessage({id, result, error: result.error});
  } catch (error) {
    console.error(error);
    self.postMessage({id, error: "Browser demo unavailable. Check the connection and reload, or download the local Python app."});
  }
};
