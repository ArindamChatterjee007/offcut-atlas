export const browserDemo = false;

export async function api(path, data) {
  const response = await fetch(`/api/${path}`, data ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data)
  } : {});
  const output = await response.json();
  if (!response.ok) throw new Error(output.error || `Request failed (${response.status}).`);
  return output;
}
