interface Provider {
  name: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  /** OpenRouter rejects or deprioritises free-tier calls without attribution headers. */
  extraHeaders?: Record<string, string>;
  /** Extra top-level body fields (e.g. disable reasoning on slow free models). */
  extraBody?: Record<string, unknown>;
}

/** OpenRouter free reasoning models spend 30s+ thinking; we only want the JSON. */
function extraBody(baseUrl: string): Record<string, unknown> {
  if (!baseUrl.includes("openrouter.ai")) return {};
  return { reasoning: { enabled: false } };
}

function attributionHeaders(baseUrl: string): Record<string, string> {
  if (!baseUrl.includes("openrouter.ai")) return {};
  return {
    "HTTP-Referer": process.env.APP_PUBLIC_URL ?? "http://localhost:3000",
    "X-Title": "Same Mistake",
  };
}

function providers(): Provider[] {
  const list: Provider[] = [];
  if (process.env.PRIMARY_API_KEY) {
    const baseUrl = process.env.PRIMARY_BASE_URL ?? "https://api.qnaigc.com/v1";
    list.push({
      name: "primary",
      baseUrl,
      model: process.env.PRIMARY_MODEL ?? "qiniu/conatus-free",
      apiKey: process.env.PRIMARY_API_KEY,
      extraHeaders: attributionHeaders(baseUrl),
      extraBody: extraBody(baseUrl),
    });
  }
  if (process.env.FALLBACK_API_KEY) {
    const baseUrl = process.env.FALLBACK_BASE_URL ?? "https://openrouter.ai/api/v1";
    list.push({
      name: "fallback",
      baseUrl,
      model: process.env.FALLBACK_MODEL ?? "nvidia/nemotron-3.5-lightning:free",
      apiKey: process.env.FALLBACK_API_KEY,
      extraHeaders: attributionHeaders(baseUrl),
      extraBody: extraBody(baseUrl),
    });
  }
  return list;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function callOnce(p: Provider, prompt: string, signal: AbortSignal): Promise<string> {
  const res = await fetch(`${p.baseUrl}/chat/completions`, {
    method: "POST",
    signal,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${p.apiKey}`,
      ...(p.extraHeaders ?? {}),
    },
    body: JSON.stringify({
      model: p.model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [{ role: "user", content: prompt }],
      ...(p.extraBody ?? {}),
    }),
  });

  if (!res.ok) {
    throw new Error(`${p.name} HTTP ${res.status}`);
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) {
    throw new Error(`${p.name} returned an empty completion`);
  }
  return text;
}

/** Strips code fences some models wrap around JSON. */
function extractJson(text: string): unknown {
  const cleaned = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("No JSON object in completion");
  return JSON.parse(cleaned.slice(start, end + 1));
}

export class LlmUnavailableError extends Error {}

/**
 * Tries the primary provider with one backoff retry (free tiers rate-limit
 * sporadically), then each remaining provider. Never fabricates a result:
 * callers get an exception so the UI can show a retryable failure.
 */
export async function completeJson<T>(
  prompt: string,
  validate: (value: unknown) => T,
): Promise<T> {
  const list = providers();
  if (list.length === 0) {
    throw new LlmUnavailableError("No model provider configured. Set PRIMARY_API_KEY.");
  }

  const problems: string[] = [];
  for (const p of list) {
    const attempts = p.name === "primary" ? 3 : 1;
    for (let i = 0; i < attempts; i++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45_000);
      try {
        const text = await callOnce(p, prompt, controller.signal);
        return validate(extractJson(text));
      } catch (err) {
        problems.push(err instanceof Error ? err.message : String(err));
        if (i < attempts - 1) await sleep(1000 * 2 ** i);
      } finally {
        clearTimeout(timer);
      }
    }
  }
  throw new LlmUnavailableError(problems.join("; "));
}
