export async function post_json<T>(
  url: string,
  init: {
    headers?: Record<string, string>;
    body: Record<string, unknown>;
    timeout_ms: number;
  },
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.max(1, init.timeout_ms));
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(init.headers ?? {}),
      },
      body: JSON.stringify(init.body),
      signal: controller.signal,
    });

    const text = await response.text();
    if (!response.ok) {
      throw new Error(`Provider HTTP ${response.status}: ${text.slice(0, 500)}`);
    }

    try {
      return JSON.parse(text) as T;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Provider returned invalid JSON: ${message}`);
    }
  } finally {
    clearTimeout(timeout);
  }
}
