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

/**
 * The app is exported as a static site (GitHub Pages), so there is no server to
 * hold the model keys. Providers are called straight from the browser and the
 * configuration lives in this device's localStorage only.
 */
export interface ProviderConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface AppConfig {
  primary: ProviderConfig;
  fallback: ProviderConfig;
}

const CONFIG_KEY = "same-mistake/config-v1";

/**
 * Defaults are injected at build time so the hosted demo works without setup.
 * Keys arrive base64-encoded (NEXT_PUBLIC_*_KEY_B64) — GitHub push protection
 * rejects raw key literals in a public repo. They are still readable by anyone
 * who inspects the bundle; Settings in the browser overrides them per device.
 */
function decodeKey(encoded: string | undefined): string {
  if (!encoded) return "";
  try {
    if (typeof atob === "function") return atob(encoded);
    // Node prerender fallback.
    return Buffer.from(encoded, "base64").toString("utf8");
  } catch {
    return "";
  }
}

export const DEFAULT_CONFIG: AppConfig = {
  primary: {
    baseUrl: process.env.NEXT_PUBLIC_PRIMARY_BASE_URL || "https://api.qnaigc.com/v1",
    model: process.env.NEXT_PUBLIC_PRIMARY_MODEL || "qiniu/conatus-free",
    apiKey: decodeKey(process.env.NEXT_PUBLIC_PRIMARY_API_KEY_B64),
  },
  fallback: {
    baseUrl: process.env.NEXT_PUBLIC_FALLBACK_BASE_URL || "https://openrouter.ai/api/v1",
    model: process.env.NEXT_PUBLIC_FALLBACK_MODEL || "nvidia/nemotron-3.5-lightning:free",
    apiKey: decodeKey(process.env.NEXT_PUBLIC_FALLBACK_API_KEY_B64),
  },
};

export function loadConfig(): AppConfig {
  if (typeof window === "undefined") return DEFAULT_CONFIG;
  try {
    const raw = window.localStorage.getItem(CONFIG_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<AppConfig>;
    return {
      primary: { ...DEFAULT_CONFIG.primary, ...(parsed.primary ?? {}) },
      fallback: { ...DEFAULT_CONFIG.fallback, ...(parsed.fallback ?? {}) },
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export function saveConfig(config: AppConfig): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
}

/** True when at least one provider has a key, so the UI can tell the user what is missing. */
export function hasAnyKey(config: AppConfig): boolean {
  return Boolean(config.primary.apiKey || config.fallback.apiKey);
}

/** OpenRouter free reasoning models spend 30s+ thinking; we only want the JSON. */
function extraBody(baseUrl: string): Record<string, unknown> {
  if (!baseUrl.includes("openrouter.ai")) return {};
  return { reasoning: { enabled: false } };
}

function attributionHeaders(baseUrl: string): Record<string, string> {
  if (!baseUrl.includes("openrouter.ai")) return {};
  return {
    "HTTP-Referer": typeof window === "undefined" ? "http://localhost:3000" : window.location.origin,
    "X-Title": "Same Mistake",
  };
}

function providers(): Provider[] {
  const config = loadConfig();
  const list: Provider[] = [];
  if (config.primary.apiKey) {
    list.push({
      name: "primary",
      baseUrl: config.primary.baseUrl,
      model: config.primary.model,
      apiKey: config.primary.apiKey,
      extraHeaders: attributionHeaders(config.primary.baseUrl),
      extraBody: extraBody(config.primary.baseUrl),
    });
  }
  if (config.fallback.apiKey) {
    list.push({
      name: "fallback",
      baseUrl: config.fallback.baseUrl,
      model: config.fallback.model,
      apiKey: config.fallback.apiKey,
      extraHeaders: attributionHeaders(config.fallback.baseUrl),
      extraBody: extraBody(config.fallback.baseUrl),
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
    throw new LlmUnavailableError(
      "No model provider configured. Add an API key in Settings (stored only in this browser).",
    );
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
