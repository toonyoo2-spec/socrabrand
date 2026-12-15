// Retry only reads. A lost response to a write does not mean it failed.
export async function requestWithTimeout(url, init = {}, timeout = 18000) {
  const read = (init.method ?? 'GET').toUpperCase() === 'GET';
  for (let attempt = 0; ; attempt++) {
    let wait = 450;
    try {
      const response = await fetch(url, {...init, signal: init.signal ?? AbortSignal.timeout(timeout)});
      if (!read || attempt || ![408,429,500,502,503,504].includes(response.status)) return response;
      const hint = response.headers.get('Retry-After');
      if (hint) {
        const ms = /^\d+$/.test(hint) ? Number(hint)*1000 : Date.parse(hint)-Date.now();
        if (ms > 4000) return response;
        if (Number.isFinite(ms)) wait = Math.max(wait, ms);
      }
      await response.body?.cancel().catch(() => {});
    } catch (error) {
      if (!read || attempt || init.signal?.aborted || !['TypeError','TimeoutError'].includes(error.name)) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, wait));
  }
}
