"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Lightbulb,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { cluster, diagnose } from "@/lib/analyze";
import { load, newId, save } from "@/lib/store";
import {
  DEFAULT_CONFIG,
  hasAnyKey,
  loadConfig,
  saveConfig,
  type AppConfig,
} from "@/lib/llm";
import {
  PATTERN_LABEL,
  REASON_LABEL,
  isRealError,
  type GeneratedNode,
  type Insight,
  type Mistake,
  type UserReason,
} from "@/lib/types";

const REASONS: UserReason[] = ["concept", "execution", "method", "unsure"];

/** Models are inconsistent about capitalising the first word of a sentence. */
const sentence = (text: string) =>
  text ? text.charAt(0).toUpperCase() + text.slice(1) : text;

export default function Page() {
  const [mistakes, setMistakes] = useState<Mistake[]>([]);
  const [insights, setInsights] = useState<Insight[]>([]);
  const [generatedNodes, setGeneratedNodes] = useState<GeneratedNode[]>([]);
  const [ready, setReady] = useState(false);

  const [title, setTitle] = useState("");
  const [answer, setAnswer] = useState("");
  const [reason, setReason] = useState<UserReason>("unsure");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /**
   * Clustering runs after a diagnosis and can fail on its own, usually a rate
   * limit. Swallowing that silently hides the headline feature, so it gets a
   * visible state and its own retry.
   */
  const [scan, setScan] = useState<{ busy: boolean; error: string | null }>({
    busy: false,
    error: null,
  });
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    setConfig(loadConfig());
  }, []);

  useEffect(() => {
    const snapshot = load();
    setMistakes(snapshot.mistakes);
    setInsights(snapshot.insights);
    setGeneratedNodes(snapshot.generatedNodes);
    setReady(true);
  }, []);

  useEffect(() => {
    if (ready) save({ mistakes, insights, generatedNodes });
  }, [ready, mistakes, insights, generatedNodes]);

  const byId = useMemo(
    () => new Map(mistakes.map((m) => [m.id, m] as const)),
    [mistakes],
  );

  async function runAnalysis(draft: Mistake, existing: Mistake[]) {
    const { newNode, ...result } = await diagnose(
      {
        title: draft.title,
        userAnswer: draft.userAnswer,
        userReason: draft.userReason,
      },
      generatedNodes,
    );
    const analyzed: Mistake = { ...draft, ...result, status: "analyzed" };

    if (newNode && analyzed.nodeId) {
      const id = analyzed.nodeId;
      setGeneratedNodes((prev) =>
        prev.some((n) => n.id === id)
          ? prev
          : [...prev, { id, ...newNode, createdAt: Date.now() }],
      );
    }

    const all = [analyzed, ...existing.filter((m) => m.id !== analyzed.id)];
    setMistakes(all);

    await runScan(analyzed, all);
  }

  /** Compares one mistake against the rest. Never discards an existing diagnosis. */
  async function runScan(target: Mistake, all: Mistake[]) {
    setScan({ busy: true, error: null });
    try {
      setInsights(await cluster(target, all, insights));
      setScan({ busy: false, error: null });
    } catch (err) {
      setScan({
        busy: false,
        error: err instanceof Error ? err.message : "Pattern scan failed",
      });
    }
  }

  /** Re-runs the comparison without re-diagnosing anything. */
  async function rescan() {
    const target = mistakes.find(
      (m) => m.status === "analyzed" && m.mechanism && m.mechanism !== "none",
    );
    if (!target || scan.busy) return;
    await runScan(target, mistakes);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim() || busy) return;

    setBusy(true);
    setError(null);

    const draft: Mistake = {
      id: newId(),
      createdAt: Date.now(),
      title: title.trim(),
      userAnswer: answer.trim(),
      userReason: reason,
      nodeId: null,
      nodeName: null,
      errorPattern: null,
      concreteDetail: null,
      mechanism: null,
      reasonOverridden: false,
      confidence: null,
      missingInfo: null,
      status: "pending",
    };

    const existing = mistakes;
    setMistakes([draft, ...existing]);

    try {
      await runAnalysis(draft, existing);
      setTitle("");
      setAnswer("");
      setReason("unsure");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Analysis failed";
      setError(message);
      setMistakes([
        { ...draft, status: "failed", failureReason: message },
        ...existing,
      ]);
    } finally {
      setBusy(false);
    }
  }

  async function retry(mistake: Mistake) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const rest = mistakes.filter((m) => m.id !== mistake.id);
    setMistakes([{ ...mistake, status: "pending" }, ...rest]);
    try {
      await runAnalysis({ ...mistake, status: "pending" }, rest);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Analysis failed";
      setError(message);
      setMistakes([{ ...mistake, status: "failed", failureReason: message }, ...rest]);
    } finally {
      setBusy(false);
    }
  }

  function remove(id: string) {
    setMistakes((prev) => prev.filter((m) => m.id !== id));
    setInsights((prev) =>
      prev
        .map((i) => ({ ...i, mistakeIds: i.mistakeIds.filter((m) => m !== id) }))
        .filter((i) => i.mistakeIds.length >= 2),
    );
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div>
          <h1>Same Mistake</h1>
          <p>You think you got a pile of questions wrong. It was one thing, over and over.</p>
        </div>
        <span className="tag" title="Preset subject; others are added as you log them">
          {["Linux system administration", ...new Set(generatedNodes.map((n) => n.subject))]
            .slice(0, 3)
            .join(" · ")}
          {new Set(generatedNodes.map((n) => n.subject)).size > 2 ? " ..." : ""}
        </span>
        <button
          className="ghost"
          type="button"
          title="Model provider settings (stored in this browser only)"
          onClick={() => setShowSettings(true)}
        >
          Settings
        </button>
      </header>

      {!hasAnyKey(config) && (
        <p className="error">
          <AlertTriangle size={14} /> No model provider configured yet. Add an API key in{" "}
          <button
            className="ghost"
            type="button"
            style={{ marginLeft: 2 }}
            onClick={() => setShowSettings(true)}
          >
            Settings
          </button>{" "}
          — keys stay in this browser only.
        </p>
      )}

      {showSettings && (
        <ConfigPanel
          config={config}
          onSave={(next) => {
            setConfig(next);
            saveConfig(next);
            setShowSettings(false);
          }}
          onClose={() => setShowSettings(false)}
        />
      )}

      <div className="layout">
        <form onSubmit={submit}>
          <p className="section-title">Log a mistake</p>

          <label className="field">
            <span>Question or task</span>
            <textarea
              rows={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Schedule a job that runs every 2 days at 02:00"
            />
          </label>

          <label className="field">
            <span>What you answered</span>
            <textarea
              rows={3}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="2 2 * * * date >> /tmp/a.log"
            />
          </label>

          <div className="field">
            <span>Your own guess at why</span>
            <div className="segmented">
              {REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={reason === r}
                  onClick={() => setReason(r)}
                >
                  {REASON_LABEL[r]}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <p className="error">
              <AlertTriangle size={14} /> {error}
            </p>
          )}

          <button className="primary" type="submit" disabled={busy || !title.trim()}>
            {busy ? <Loader2 size={16} className="spin" /> : <Plus size={16} />}
            {busy ? "Analysing" : "Analyse"}
          </button>
        </form>

        <div>
          <p className="section-title">
            <span>What keeps happening</span>
            <span>
              {scan.busy ? (
                <>
                  <Loader2 size={12} className="spin" /> comparing
                </>
              ) : (
                `${insights.length} found`
              )}
            </span>
          </p>

          {scan.error && (
            <p className="error">
              <AlertTriangle size={14} /> Could not compare this mistake against the others:{" "}
              {scan.error}
              <button
                className="ghost"
                style={{ marginLeft: 8 }}
                onClick={rescan}
                disabled={scan.busy}
              >
                <RotateCcw size={13} /> Compare again
              </button>
            </p>
          )}

          {insights.length === 0 ? (
            <div className="empty">
              {mistakes.filter((m) => m.status === "analyzed" && isRealError(m.errorPattern))
                .length >= 2 ? (
                <>
                  No shared root cause yet. These mistakes were compared against each other and
                  came out genuinely different.
                  <br />
                  <button
                    className="ghost"
                    style={{ marginTop: 10 }}
                    onClick={rescan}
                    disabled={scan.busy}
                  >
                    <RotateCcw size={13} /> Compare again
                  </button>
                </>
              ) : (
                <>
                  Log at least two mistakes. When they turn out to share one root cause, it shows
                  up here.
                </>
              )}
            </div>
          ) : (
            insights.map((insight) => {
              const members = insight.mistakeIds
                .map((id) => byId.get(id))
                .filter((m): m is Mistake => Boolean(m));
              const patterns = Array.from(
                new Set(members.map((m) => m.errorPattern).filter(isRealError)),
              );
              const subjects = Array.from(
                new Set(members.map((m) => m.subject).filter(Boolean)),
              );

              return (
              <article key={insight.id} className="card insight">
                <h3>
                  <Lightbulb size={15} /> {sentence(insight.rootCause)}
                </h3>
                <p style={{ margin: "4px 0 0", color: "var(--muted)", fontSize: 13 }}>
                  {sentence(insight.advice)}
                </p>
                <div className="meta">
                  {patterns.map((p) => (
                    <span key={p} className="tag pattern">
                      {PATTERN_LABEL[p!]}
                    </span>
                  ))}
                  <span>{insight.mistakeIds.length} mistakes</span>
                  {subjects.length > 1 && (
                    <span title="The same habit showed up in more than one subject">
                      across {subjects.length} subjects
                    </span>
                  )}
                </div>
                <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 13, color: "var(--muted)" }}>
                  {insight.mistakeIds.map((id) => (
                    <li key={id}>{byId.get(id)?.concreteDetail ?? byId.get(id)?.title}</li>
                  ))}
                </ul>
              </article>
              );
            })
          )}

          <p className="section-title" style={{ marginTop: 24 }}>
            <span>Logged mistakes</span>
            <span>{mistakes.length}</span>
          </p>

          {mistakes.length === 0 ? (
            <div className="empty">Nothing logged yet.</div>
          ) : (
            mistakes.map((m) => (
              <article key={m.id} className="card">
                <h3>{m.title}</h3>

                {m.status === "pending" && (
                  <p className="meta">
                    <Loader2 size={13} className="spin" /> Analysing
                  </p>
                )}

                {m.status === "failed" && (
                  <>
                    <p className="meta" style={{ color: "var(--danger)" }}>
                      <AlertTriangle size={13} /> {m.failureReason}
                    </p>
                    <div className="meta">
                      <button className="ghost" onClick={() => retry(m)} disabled={busy}>
                        <RotateCcw size={13} /> Retry
                      </button>
                      <button className="ghost" onClick={() => remove(m.id)}>
                        <Trash2 size={13} /> Remove
                      </button>
                    </div>
                  </>
                )}

                {m.status === "analyzed" && (
                  <>
                    <p style={{ margin: "4px 0 0", fontSize: 14 }}>{m.concreteDetail}</p>
                    {isRealError(m.errorPattern) && m.mechanism !== "none" && (
                      <p className="mechanism">{m.mechanism}</p>
                    )}
                    <div className="meta">
                      {m.errorPattern && (
                        <span
                          className="tag pattern"
                          style={
                            isRealError(m.errorPattern)
                              ? undefined
                              : { borderColor: "var(--ok)", color: "var(--ok)" }
                          }
                        >
                          {PATTERN_LABEL[m.errorPattern]}
                        </span>
                      )}
                      {m.nodeName && (
                        <span
                          className={m.nodeGenerated ? "tag generated" : "tag"}
                          title={
                            m.nodeGenerated
                              ? `Added for ${m.subject ?? "a new subject"} during analysis`
                              : undefined
                          }
                        >
                          {m.nodeName}
                        </span>
                      )}
                      {typeof m.confidence === "number" && (
                        <span
                          title="How confident the diagnosis is"
                          style={{
                            color: m.confidence < 0.5 ? "var(--warn)" : "var(--muted)",
                          }}
                        >
                          {m.confidence < 0.5 ? <AlertTriangle size={12} /> : <Check size={12} />}{" "}
                          {Math.round(m.confidence * 100)}%
                        </span>
                      )}
                      {m.reasonOverridden && (
                        <span title="Your guess at the cause did not match the evidence">
                          your guess overridden
                        </span>
                      )}
                      <button className="ghost" onClick={() => retry(m)} disabled={busy}>
                        <RotateCcw size={13} /> Re-analyse
                      </button>
                      <button className="ghost" onClick={() => remove(m.id)}>
                        <Trash2 size={13} /> Remove
                      </button>
                    </div>
                    {m.missingInfo && (
                      <p className="meta" style={{ color: "var(--warn)" }}>
                        {m.missingInfo}
                      </p>
                    )}
                  </>
                )}
              </article>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function ConfigPanel({
  config,
  onSave,
  onClose,
}: {
  config: AppConfig;
  onSave: (next: AppConfig) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<AppConfig>(config);
  const field = (p: "primary" | "fallback", key: "baseUrl" | "model" | "apiKey") => (
    <label className="field" style={{ marginBottom: 8 }}>
      <span>{key === "apiKey" ? "API key" : key === "baseUrl" ? "Base URL" : "Model"}</span>
      <input
        type="text"
        value={draft[p][key]}
        onChange={(e) =>
          setDraft({ ...draft, [p]: { ...draft[p], [key]: e.target.value } })
        }
      />
    </label>
  );

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h3>Model provider settings</h3>
      <p className="meta" style={{ marginTop: 0 }}>
        Keys are sent straight from this browser to the provider; they are stored only in this
        browser&#39;s localStorage and never uploaded anywhere.
      </p>

      <p className="section-title" style={{ marginTop: 12 }}>
        Primary
      </p>
      {field("primary", "baseUrl")}
      {field("primary", "model")}
      {field("primary", "apiKey")}

      <p className="section-title" style={{ marginTop: 12 }}>
        Fallback (used when primary fails)
      </p>
      {field("fallback", "baseUrl")}
      {field("fallback", "model")}
      {field("fallback", "apiKey")}

      <div className="meta">
        <button
          className="primary"
          type="button"
          onClick={() => onSave(draft)}
        >
          Save
        </button>
        <button className="ghost" type="button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}