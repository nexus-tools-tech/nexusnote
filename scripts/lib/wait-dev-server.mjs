/**
 * Poll until the dev/preview HTTP server responds (used before Tauri opens devUrl).
 */
export async function waitForDevServer(url, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = '';

  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      if (res.ok) return;
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 300));
  }

  throw new Error(`Dev server not ready at ${url} (${lastError})`);
}
