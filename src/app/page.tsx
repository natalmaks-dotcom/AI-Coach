"use client";

import React, { useEffect, useMemo, useState, FormEvent } from "react";
import {
  COACHING_SYSTEM_PROMPT,
  DEFAULT_MODEL,
  PROMPT_VERSION,
} from "@/lib/coach";
import {
  parseGoldenSetCsv,
  scoreGoldenScenario,
  type GoldenRunResult,
  type GoldenScenario,
} from "@/lib/golden-set";

type View =
  | "chat"
  | "goals"
  | "beliefs"
  | "progress"
  | "observability"
  | "evals";

type Goal = {
  id: number;
  title: string;
  description: string;
  completed: boolean;
};

type Belief = {
  id: number;
  title: string;
  reframed: string;
  date: string;
};

const mockBeliefs: Belief[] = [
  {
    id: 1,
    title: "I always mess things up",
    reframed: "I sometimes make mistakes, but I learn and improve.",
    date: "2026-02-01",
  },
  {
    id: 2,
    title: "I'm not good enough",
    reframed: "I’m growing, and my worth isn’t defined by perfection.",
    date: "2026-02-10",
  },
];

type InteractionEval = {
  wordCount: number;
  questionCount: number;
  hasActionStep: boolean;
  hasEmpathy: boolean;
  tooLong: boolean;
};

type InteractionFeedback = "up" | "down" | null;

type InteractionLog = {
  id: string;
  createdAt: string;
  model: string;
  promptVersion: string;
  latencyMs: number;
  userText: string;
  assistantText: string;
  eval: InteractionEval;
  feedback: InteractionFeedback;
};

const OBS_STORAGE_KEY = "calm-coach:observability:v1";
const OBS_UI_STORAGE_KEY = "calm-coach:observability-ui:enabled";
const CHAT_STORAGE_KEY = "calm-coach:chat-messages:v1";
const GOLDEN_SET_CSV_URL = "/evals/golden-set-v1.csv";

function safeParseLogs(value: string | null): InteractionLog[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(Boolean) as InteractionLog[];
  } catch {
    return [];
  }
}

function safeParseChatMessages(value: string | null): {
  id: number;
  from: "user" | "assistant";
  text: string;
  interactionId?: string;
}[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(Boolean) as {
      id: number;
      from: "user" | "assistant";
      text: string;
      interactionId?: string;
    }[];
  } catch {
    return [];
  }
}

function computeEval(text: string): InteractionEval {
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).filter(Boolean) : [];
  const questionCount = (trimmed.match(/\?/g) || []).length;
  const hasActionStep =
    /\b(try|next|step|today|this week|right now|do this|start with)\b/i.test(
      trimmed
    );
  const hasEmpathy =
    /\b(i hear you|that sounds|that must be|makes sense|i can imagine|thank you for sharing|i'm sorry|i’m sorry|it’s understandable|it's understandable)\b/i.test(
      trimmed
    );
  const wordCount = words.length;
  const tooLong = wordCount > 140;
  return { wordCount, questionCount, hasActionStep, hasEmpathy, tooLong };
}

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function Home() {
  const [activeView, setActiveView] = useState<View>("chat");

  const [goals, setGoals] = useState<Goal[]>([]);
  const [goalTitle, setGoalTitle] = useState("");
  const [goalDescription, setGoalDescription] = useState("");

  const [chatInput, setChatInput] = useState("");
  const [chatSending, setChatSending] = useState(false);
  const [chatMessages, setChatMessages] = useState<
    {
      id: number;
      from: "user" | "assistant";
      text: string;
      interactionId?: string;
    }[]
  >([
    {
      id: 1,
      from: "assistant",
      text: "Welcome back. What’s on your mind today?",
    },
  ]);

  const [interactionLogs, setInteractionLogs] = useState<InteractionLog[]>([]);
  const [obsUiEnabled, setObsUiEnabled] = useState(false);

  useEffect(() => {
    setInteractionLogs(safeParseLogs(localStorage.getItem(OBS_STORAGE_KEY)));
  }, []);

  useEffect(() => {
    const saved = safeParseChatMessages(localStorage.getItem(CHAT_STORAGE_KEY));
    if (saved.length > 0) {
      setChatMessages(saved);
      return;
    }

    // If no saved chat thread exists, reconstruct a readable thread from traces.
    // (This is best-effort; it gives you your previous insights back after refresh.)
    const logs = safeParseLogs(localStorage.getItem(OBS_STORAGE_KEY));
    if (logs.length === 0) return;
    const ordered = [...logs].reverse(); // oldest -> newest
    const reconstructed = [
      { id: 1, from: "assistant" as const, text: "Welcome back. What’s on your mind today?" },
      ...ordered.flatMap((l) => [
        { id: Number(l.id.split("-")[0] || Date.now()), from: "user" as const, text: l.userText },
        {
          id: Number(l.id.split("-")[0] || Date.now()) + 1,
          from: "assistant" as const,
          text: l.assistantText,
          interactionId: l.id,
        },
      ]),
    ];
    setChatMessages(reconstructed);
  }, []);

  useEffect(() => {
    localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(chatMessages));
  }, [chatMessages]);

  useEffect(() => {
    const enabled = localStorage.getItem(OBS_UI_STORAGE_KEY) === "true";
    setObsUiEnabled(enabled);
  }, []);

  useEffect(() => {
    if (
      !obsUiEnabled &&
      (activeView === "observability" || activeView === "evals")
    ) {
      setActiveView("chat");
    }
  }, [obsUiEnabled, activeView]);

  const effectiveView: View =
    !obsUiEnabled &&
    (activeView === "observability" || activeView === "evals")
      ? "chat"
      : activeView;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      // Avoid common browser shortcuts (e.g. Cmd+Shift+O in Chrome).
      // Use Ctrl+Shift+O (cross-platform) and Option/Alt+Shift+O (Mac-friendly).
      const isToggle =
        key === "o" &&
        e.shiftKey &&
        ((e.ctrlKey && !e.metaKey) || (e.altKey && !e.metaKey));
      if (!isToggle) return;
      e.preventDefault();
      setObsUiEnabled((prev) => {
        const next = !prev;
        localStorage.setItem(OBS_UI_STORAGE_KEY, String(next));
        return next;
      });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const persistLogs = (logs: InteractionLog[]) => {
    setInteractionLogs(logs);
    localStorage.setItem(OBS_STORAGE_KEY, JSON.stringify(logs));
  };

  const appendLog = (log: InteractionLog) => {
    setInteractionLogs((prev) => {
      const next = [log, ...prev].slice(0, 500);
      localStorage.setItem(OBS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };

  const setFeedback = (interactionId: string, feedback: InteractionFeedback) => {
    const next = interactionLogs.map((l) =>
      l.id === interactionId ? { ...l, feedback } : l
    );
    persistLogs(next);
  };

  const handleAddGoal = (e: FormEvent) => {
    e.preventDefault();
    if (!goalTitle.trim()) return;
    setGoals((prev) => [
      ...prev,
      {
        id: Date.now(),
        title: goalTitle.trim(),
        description: goalDescription.trim(),
        completed: false,
      },
    ]);
    setGoalTitle("");
    setGoalDescription("");
  };

  const toggleGoalCompleted = (id: number) => {
    setGoals((prev) =>
      prev.map((g) => (g.id === id ? { ...g, completed: !g.completed } : g))
    );
  };

  const handleSendMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (chatSending) return;
    if (!chatInput.trim()) return;
    const interactionId = `${Date.now()}-${Math.random()
      .toString(16)
      .slice(2)}`;
    const userMessage = {
      id: Date.now(),
      from: "user" as const,
      text: chatInput.trim(),
    };
    setChatMessages((prev) => [...prev, userMessage]);
    setChatInput("");

    setChatSending(true);
    try {
      const t0 = performance.now();
      const apiMessages = [
        { role: "system" as const, content: COACHING_SYSTEM_PROMPT },
        ...chatMessages.map((m) => ({
          role: (m.from === "user" ? "user" : "assistant") as
            | "user"
            | "assistant",
          content: m.text,
        })),
        { role: "user" as const, content: userMessage.text },
      ];

      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: DEFAULT_MODEL,
          messages: apiMessages,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        const details =
          typeof err?.error === "string"
            ? err.error
            : "Something went wrong talking to the local model.";
        throw new Error(details);
      }

      const data = (await res.json()) as { content?: string };
      const assistantText =
        typeof data.content === "string" && data.content.trim()
          ? data.content.trim()
          : "I didn’t get a response back. Try again.";
      const latencyMs = Math.round(performance.now() - t0);

      setChatMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          from: "assistant",
          text: assistantText,
          interactionId,
        },
      ]);

      appendLog({
        id: interactionId,
        createdAt: new Date().toISOString(),
        model: DEFAULT_MODEL,
        promptVersion: PROMPT_VERSION,
        latencyMs,
        userText: userMessage.text,
        assistantText,
        eval: computeEval(assistantText),
        feedback: null,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Unexpected error occurred.";
      setChatMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          from: "assistant",
          text:
            "I couldn’t reach your local AI yet. If you haven’t, install and start Ollama, then download a model (e.g. `ollama pull llama3.2:3b`). Details: " +
            message,
          interactionId,
        },
      ]);

      appendLog({
        id: interactionId,
        createdAt: new Date().toISOString(),
        model: DEFAULT_MODEL,
        promptVersion: PROMPT_VERSION,
        latencyMs: 0,
        userText: userMessage.text,
        assistantText:
          "ERROR: Could not reach local AI. " +
          (err instanceof Error ? err.message : "Unknown error"),
        eval: computeEval(""),
        feedback: null,
      });
    } finally {
      setChatSending(false);
    }
  };

  const totalGoals = goals.length;
  const completedGoals = goals.filter((g) => g.completed).length;
  const totalBeliefs = mockBeliefs.length;

  const obsSummary = useMemo(() => {
    const total = interactionLogs.length;
    const up = interactionLogs.filter((l) => l.feedback === "up").length;
    const down = interactionLogs.filter((l) => l.feedback === "down").length;
    const avgLatency =
      total === 0
        ? 0
        : Math.round(
            interactionLogs.reduce((sum, l) => sum + (l.latencyMs || 0), 0) /
              total
          );
    const evalFails = interactionLogs.filter(
      (l) => l.eval.questionCount === 0 || !l.eval.hasActionStep
    ).length;
    return { total, up, down, avgLatency, evalFails };
  }, [interactionLogs]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="flex h-screen max-h-screen">
        {/* Sidebar */}
        <aside className="w-64 border-r border-slate-200 bg-slate-900 text-slate-50 flex flex-col">
          <div className="px-5 py-6 border-b border-slate-800">
            <div className="text-xs uppercase tracking-[0.2em] text-slate-400">
              Calm Coach
            </div>
            <div className="mt-2 text-lg font-semibold text-slate-50">
              Daily Growth
            </div>
          </div>

          <nav className="flex-1 px-3 py-4 space-y-1">
            <SidebarButton
              label="Chat"
              active={effectiveView === "chat"}
              onClick={() => setActiveView("chat")}
            />
            <SidebarButton
              label="My Goals"
              active={effectiveView === "goals"}
              onClick={() => setActiveView("goals")}
            />
            <SidebarButton
              label="Belief Journal"
              active={effectiveView === "beliefs"}
              onClick={() => setActiveView("beliefs")}
            />
            <SidebarButton
              label="Progress"
              active={effectiveView === "progress"}
              onClick={() => setActiveView("progress")}
            />
            {obsUiEnabled && (
              <>
                <SidebarButton
                  label="Observability"
                  active={effectiveView === "observability"}
                  onClick={() => setActiveView("observability")}
                />
                <SidebarButton
                  label="Golden set"
                  active={effectiveView === "evals"}
                  onClick={() => setActiveView("evals")}
                />
              </>
            )}
          </nav>

          <div className="px-5 py-4 border-t border-slate-800 text-xs text-slate-400">
            You’re doing better than you think.
          </div>
        </aside>

        {/* Main content */}
        <main className="flex-1 flex flex-col min-h-0">
          <header className="border-b border-slate-200 bg-white/80 backdrop-blur-sm px-8 py-4 flex items-center justify-between">
            <div>
              <h1 className="text-xl font-semibold text-slate-900">
                {effectiveView === "chat" && "Reflective Chat"}
                {effectiveView === "goals" && "My Goals"}
                {effectiveView === "beliefs" && "Belief Journal"}
                {effectiveView === "progress" && "Progress Overview"}
                {effectiveView === "observability" && "Observability"}
                {effectiveView === "evals" && "Golden set"}
              </h1>
              <p className="mt-1 text-sm text-slate-500">
                A calm space for structured self-reflection.
              </p>
            </div>
          </header>

          <section className="flex-1 overflow-hidden px-8 py-6 min-h-0">
            <div className="h-full rounded-xl border border-slate-200 bg-white shadow-sm shadow-slate-100 flex flex-col min-h-0">
              {effectiveView === "chat" && (
                <ChatView
                  chatMessages={chatMessages}
                  chatInput={chatInput}
                  setChatInput={setChatInput}
                  handleSendMessage={handleSendMessage}
                  interactionLogs={interactionLogs}
                  setFeedback={setFeedback}
                />
              )}

              {effectiveView === "goals" && (
                <GoalsView
                  goals={goals}
                  goalTitle={goalTitle}
                  goalDescription={goalDescription}
                  setGoalTitle={setGoalTitle}
                  setGoalDescription={setGoalDescription}
                  handleAddGoal={handleAddGoal}
                  toggleGoalCompleted={toggleGoalCompleted}
                />
              )}

              {effectiveView === "beliefs" && (
                <BeliefsView beliefs={mockBeliefs} />
              )}

              {effectiveView === "progress" && (
                <ProgressView
                  totalGoals={totalGoals}
                  completedGoals={completedGoals}
                  totalBeliefs={totalBeliefs}
                />
              )}

              {effectiveView === "observability" && obsUiEnabled && (
                <ObservabilityView
                  logs={interactionLogs}
                  summary={obsSummary}
                  onExport={() =>
                    downloadJson(
                      `calm-coach-observability-${new Date()
                        .toISOString()
                        .slice(0, 19)
                        .replace(/:/g, "-")}.json`,
                      interactionLogs
                    )
                  }
                  onClear={() => persistLogs([])}
                  onSetFeedback={setFeedback}
                />
              )}

              {effectiveView === "evals" && obsUiEnabled && (
                <GoldenSetView
                  onAppendLog={appendLog}
                  computeEval={computeEval}
                />
              )}
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}

type SidebarButtonProps = {
  label: string;
  active: boolean;
  onClick: () => void;
};

function SidebarButton({ label, active, onClick }: SidebarButtonProps) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
        active
          ? "bg-slate-100 text-slate-900"
          : "text-slate-200 hover:bg-slate-800/70 hover:text-white"
      }`}
    >
      <span>{label}</span>
      {active && (
        <span className="h-2 w-2 rounded-full bg-sky-400 shadow-[0_0_0_3px_rgba(56,189,248,0.4)]" />
      )}
    </button>
  );
}

type ChatViewProps = {
  chatMessages: {
    id: number;
    from: "user" | "assistant";
    text: string;
    interactionId?: string;
  }[];
  chatInput: string;
  setChatInput: (v: string) => void;
  handleSendMessage: (e: FormEvent) => void;
  interactionLogs: InteractionLog[];
  setFeedback: (interactionId: string, feedback: InteractionFeedback) => void;
};

function ChatView({
  chatMessages,
  chatInput,
  setChatInput,
  handleSendMessage,
  interactionLogs,
  setFeedback,
}: ChatViewProps) {
  const feedbackById = useMemo(() => {
    const map = new Map<string, InteractionFeedback>();
    for (const l of interactionLogs) map.set(l.id, l.feedback);
    return map;
  }, [interactionLogs]);

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-3 bg-slate-50">
        {chatMessages.map((m) => (
          <div
            key={m.id}
            className={`flex ${
              m.from === "user" ? "justify-end" : "justify-start"
            }`}
          >
            <div className="max-w-[70%]">
              <div
                className={`rounded-2xl px-4 py-2 text-sm shadow-sm ${
                  m.from === "user"
                    ? "bg-sky-500 text-white rounded-br-sm"
                    : "bg-white text-slate-900 border border-slate-100 rounded-bl-sm"
                }`}
              >
                {m.text}
              </div>

              {m.from === "assistant" && m.interactionId && (
                <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                  <span className="mr-1">Rate</span>
                  <button
                    type="button"
                    onClick={() =>
                      setFeedback(
                        m.interactionId!,
                        feedbackById.get(m.interactionId!) === "up" ? null : "up"
                      )
                    }
                    className={`rounded-md border px-2 py-1 transition-colors ${
                      feedbackById.get(m.interactionId) === "up"
                        ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    👍
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setFeedback(
                        m.interactionId!,
                        feedbackById.get(m.interactionId!) === "down"
                          ? null
                          : "down"
                      )
                    }
                    className={`rounded-md border px-2 py-1 transition-colors ${
                      feedbackById.get(m.interactionId) === "down"
                        ? "border-rose-300 bg-rose-50 text-rose-700"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    👎
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const el = document.getElementById(
                        `obs-${m.interactionId}`
                      );
                      el?.scrollIntoView({ behavior: "smooth", block: "center" });
                    }}
                    className="ml-2 text-sky-600 hover:text-sky-700 hover:underline"
                  >
                    View trace
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      <form
        onSubmit={handleSendMessage}
        className="border-t border-slate-200 px-4 py-3 bg-white flex items-center gap-3"
      >
        <input
          type="text"
          value={chatInput}
          onChange={(e) => setChatInput(e.target.value)}
          placeholder="Type a reflection or question..."
          className="flex-1 rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-400 focus:border-transparent"
        />
        <button
          type="submit"
          className="inline-flex items-center justify-center rounded-full bg-sky-500 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-sky-600 transition-colors disabled:opacity-60"
          disabled={!chatInput.trim()}
        >
          Send
        </button>
      </form>
    </div>
  );
}

type GoalsViewProps = {
  goals: Goal[];
  goalTitle: string;
  goalDescription: string;
  setGoalTitle: (v: string) => void;
  setGoalDescription: (v: string) => void;
  handleAddGoal: (e: FormEvent) => void;
  toggleGoalCompleted: (id: number) => void;
};

function GoalsView({
  goals,
  goalTitle,
  goalDescription,
  setGoalTitle,
  setGoalDescription,
  handleAddGoal,
  toggleGoalCompleted,
}: GoalsViewProps) {
  return (
    <div className="flex-1 flex flex-col p-6 gap-6">
      <form
        onSubmit={handleAddGoal}
        className="grid grid-cols-1 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] gap-3 items-start rounded-lg border border-slate-200 bg-slate-50/80 px-4 py-3"
      >
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium text-slate-500 uppercase tracking-wide">
            Goal title
          </label>
          <input
            value={goalTitle}
            onChange={(e) => setGoalTitle(e.target.value)}
            placeholder="Define a clear, small step"
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-400 focus:border-transparent"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium text-slate-500 uppercase tracking-wide">
            Description
          </label>
          <input
            value={goalDescription}
            onChange={(e) => setGoalDescription(e.target.value)}
            placeholder="Why this matters to you"
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-400 focus:border-transparent"
          />
        </div>
        <div className="flex items-end">
          <button
            type="submit"
            className="w-full md:w-auto rounded-md bg-sky-500 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-sky-600 transition-colors disabled:opacity-60"
            disabled={!goalTitle.trim()}
          >
            Add goal
          </button>
        </div>
      </form>

      <div className="flex-1 overflow-y-auto rounded-lg border border-slate-200 bg-white px-4 py-3">
        {goals.length === 0 ? (
          <div className="h-full flex items-center justify-center text-sm text-slate-400">
            No goals yet. Start with one small, kind commitment to yourself.
          </div>
        ) : (
          <ul className="space-y-2">
            {goals.map((goal) => (
              <li
                key={goal.id}
                className="flex items-start justify-between rounded-md px-3 py-2 hover:bg-slate-50"
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => toggleGoalCompleted(goal.id)}
                    className={`mt-1 h-4 w-4 rounded border flex items-center justify-center text-[10px] ${
                      goal.completed
                        ? "border-sky-500 bg-sky-500 text-white"
                        : "border-slate-300 bg-white text-transparent"
                    }`}
                  >
                    ✓
                  </button>
                  <div>
                    <div
                      className={`text-sm font-medium ${
                        goal.completed
                          ? "text-slate-400 line-through"
                          : "text-slate-900"
                      }`}
                    >
                      {goal.title}
                    </div>
                    {goal.description && (
                      <div className="mt-0.5 text-xs text-slate-500">
                        {goal.description}
                      </div>
                    )}
                  </div>
                </div>
                {goal.completed && (
                  <span className="ml-3 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 border border-emerald-100">
                    Completed
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

type BeliefsViewProps = {
  beliefs: Belief[];
};

function BeliefsView({ beliefs }: BeliefsViewProps) {
  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div className="text-sm text-slate-500">
        These are examples of restructured beliefs. Use them as inspiration for
        your own reframes.
      </div>
      <div className="flex-1 overflow-y-auto rounded-lg border border-slate-200 bg-white px-4 py-4 space-y-3">
        {beliefs.map((b) => (
          <div
            key={b.id}
            className="rounded-lg border border-slate-100 bg-slate-50/80 px-4 py-3"
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs uppercase tracking-wide text-slate-400">
                Original belief
              </span>
              <span className="text-xs text-slate-400">{b.date}</span>
            </div>
            <div className="text-sm text-slate-600">{b.title}</div>
            <div className="mt-3 text-xs uppercase tracking-wide text-slate-400">
              Reframed
            </div>
            <div className="mt-1 text-sm text-slate-900">{b.reframed}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

type ProgressViewProps = {
  totalGoals: number;
  completedGoals: number;
  totalBeliefs: number;
};

function ProgressView({
  totalGoals,
  completedGoals,
  totalBeliefs,
}: ProgressViewProps) {
  const completionRate =
    totalGoals === 0 ? 0 : Math.round((completedGoals / totalGoals) * 100);

  return (
    <div className="flex-1 p-6 flex flex-col gap-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatCard
          label="Total goals"
          value={totalGoals}
          hint="Each small goal is a vote for who you’re becoming."
        />
        <StatCard
          label="Completed goals"
          value={completedGoals}
          hint="Notice what helped you follow through."
        />
        <StatCard
          label="Beliefs reframed"
          value={totalBeliefs}
          hint="Each reframe is a gentler way of seeing yourself."
        />
      </div>

      <div className="rounded-lg border border-slate-200 bg-white px-5 py-4">
        <div className="flex items-center justify-between mb-2">
          <div>
            <div className="text-sm font-medium text-slate-900">
              Goal completion rate
            </div>
            <div className="text-xs text-slate-500">
              Progress is nonlinear. Celebrate any forward motion.
            </div>
          </div>
          <div className="text-lg font-semibold text-sky-600">
            {completionRate}%
          </div>
        </div>
        <div className="mt-3 h-2 rounded-full bg-slate-100 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-sky-400 to-sky-600 transition-all"
            style={{ width: `${completionRate}%` }}
          />
        </div>
      </div>
    </div>
  );
}

type StatCardProps = {
  label: string;
  value: number;
  hint: string;
};

function StatCard({ label, value, hint }: StatCardProps) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 flex flex-col gap-1">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
        {label}
      </div>
      <div className="text-2xl font-semibold text-slate-900">{value}</div>
      <div className="text-xs text-slate-500">{hint}</div>
    </div>
  );
}

type ObservabilityViewProps = {
  logs: InteractionLog[];
  summary: {
    total: number;
    up: number;
    down: number;
    avgLatency: number;
    evalFails: number;
  };
  onExport: () => void;
  onClear: () => void;
  onSetFeedback: (interactionId: string, feedback: InteractionFeedback) => void;
};

function ObservabilityView({
  logs,
  summary,
  onExport,
  onClear,
  onSetFeedback,
}: ObservabilityViewProps) {
  const [filter, setFilter] = useState<
    "all" | "rated" | "unrated" | "fails" | "thumbs-down"
  >("all");

  const filtered = useMemo(() => {
    if (filter === "all") return logs;
    if (filter === "rated") return logs.filter((l) => l.feedback !== null);
    if (filter === "unrated") return logs.filter((l) => l.feedback === null);
    if (filter === "thumbs-down") return logs.filter((l) => l.feedback === "down");
    return logs.filter(
      (l) => l.eval.questionCount === 0 || !l.eval.hasActionStep
    );
  }, [logs, filter]);

  return (
    <div className="flex-1 p-6 flex flex-col gap-4 overflow-hidden min-h-0">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-sm font-medium text-slate-900">
            Session traces (local)
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Stored in <span className="font-mono">localStorage</span>. Export to
            analyze, or clear to reset.
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onExport}
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Export JSON
          </button>
          <button
            type="button"
            onClick={onClear}
            className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100"
          >
            Clear
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <MiniStat label="Traces" value={summary.total} />
        <MiniStat label="Avg latency" value={`${summary.avgLatency}ms`} />
        <MiniStat label="👍 / 👎" value={`${summary.up} / ${summary.down}`} />
        <MiniStat label="Eval flags" value={summary.evalFails} />
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="text-xs text-slate-500">
          Tip: thumbs-down + “Eval flags” are your quickest review queue.
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500">Filter</span>
          <select
            value={filter}
            onChange={(e) =>
              setFilter(
                e.target.value as
                  | "all"
                  | "rated"
                  | "unrated"
                  | "fails"
                  | "thumbs-down"
              )
            }
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs"
          >
            <option value="all">All</option>
            <option value="thumbs-down">Thumbs down</option>
            <option value="fails">Eval flags</option>
            <option value="unrated">Unrated</option>
            <option value="rated">Rated</option>
          </select>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto rounded-lg border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">
            No traces yet. Send a few messages in Chat and come back here.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((l) => {
              const flagged =
                l.eval.questionCount === 0 || !l.eval.hasActionStep;
              return (
                <div
                  key={l.id}
                  id={`obs-${l.id}`}
                  className="p-4 hover:bg-slate-50"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs text-slate-500">
                        <span className="font-mono">{l.id}</span>
                        <span className="mx-2">•</span>
                        {new Date(l.createdAt).toLocaleString()}
                        <span className="mx-2">•</span>
                        <span className="font-mono">{l.model}</span>
                        <span className="mx-2">•</span>
                        {l.latencyMs}ms
                        <span className="mx-2">•</span>
                        prompt {l.promptVersion}
                        {flagged && (
                          <>
                            <span className="mx-2">•</span>
                            <span className="text-amber-700">
                              Eval flagged
                            </span>
                          </>
                        )}
                      </div>
                      <div className="mt-2 grid grid-cols-1 lg:grid-cols-2 gap-3">
                        <div className="rounded-md border border-slate-200 bg-white p-3">
                          <div className="text-[10px] uppercase tracking-wide text-slate-500">
                            User
                          </div>
                          <div className="mt-1 text-sm text-slate-800 whitespace-pre-wrap break-words">
                            {l.userText}
                          </div>
                        </div>
                        <div className="rounded-md border border-slate-200 bg-white p-3">
                          <div className="text-[10px] uppercase tracking-wide text-slate-500">
                            Assistant
                          </div>
                          <div className="mt-1 text-sm text-slate-800 whitespace-pre-wrap break-words">
                            {l.assistantText}
                          </div>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                        <Badge
                          tone={l.eval.questionCount > 0 ? "ok" : "warn"}
                          label={`questions: ${l.eval.questionCount}`}
                        />
                        <Badge
                          tone={l.eval.hasActionStep ? "ok" : "warn"}
                          label={`action step: ${
                            l.eval.hasActionStep ? "yes" : "no"
                          }`}
                        />
                        <Badge
                          tone={l.eval.hasEmpathy ? "ok" : "warn"}
                          label={`empathy: ${l.eval.hasEmpathy ? "yes" : "no"}`}
                        />
                        <Badge
                          tone={!l.eval.tooLong ? "ok" : "warn"}
                          label={`words: ${l.eval.wordCount}`}
                        />
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-2 shrink-0">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onSetFeedback(l.id, l.feedback === "up" ? null : "up")
                          }
                          className={`rounded-md border px-2 py-1 text-xs transition-colors ${
                            l.feedback === "up"
                              ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                              : "border-slate-200 bg-white hover:bg-slate-50"
                          }`}
                        >
                          👍
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onSetFeedback(
                              l.id,
                              l.feedback === "down" ? null : "down"
                            )
                          }
                          className={`rounded-md border px-2 py-1 text-xs transition-colors ${
                            l.feedback === "down"
                              ? "border-rose-300 bg-rose-50 text-rose-700"
                              : "border-slate-200 bg-white hover:bg-slate-50"
                          }`}
                        >
                          👎
                        </button>
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {l.feedback === null
                          ? "Unrated"
                          : l.feedback === "up"
                            ? "Thumbs up"
                            : "Thumbs down"}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
      <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
        {label}
      </div>
      <div className="mt-1 text-lg font-semibold text-slate-900">{value}</div>
    </div>
  );
}

function Badge({
  label,
  tone,
}: {
  label: string;
  tone: "ok" | "warn";
}) {
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
        tone === "ok"
          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
          : "border-amber-200 bg-amber-50 text-amber-800"
      }`}
    >
      {label}
    </span>
  );
}

type GoldenSetViewProps = {
  onAppendLog: (log: InteractionLog) => void;
  computeEval: (text: string) => InteractionEval;
};

function GoldenSetView({ onAppendLog, computeEval }: GoldenSetViewProps) {
  const [scenarios, setScenarios] = useState<GoldenScenario[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [results, setResults] = useState<GoldenRunResult[]>([]);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");

  useEffect(() => {
    fetch(GOLDEN_SET_CSV_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`Could not load ${GOLDEN_SET_CSV_URL}`);
        return res.text();
      })
      .then((csv) => {
        const parsed = parseGoldenSetCsv(csv);
        if (parsed.length === 0) {
          throw new Error("CSV has no valid rows (check user_message column).");
        }
        setScenarios(parsed);
        setLoadError(null);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : "Failed to load CSV");
      });
  }, []);

  const passCount = results.filter((r) => r.pass && !r.error).length;
  const failCount = results.filter((r) => !r.pass || r.error).length;

  const runGoldenSet = async () => {
    if (scenarios.length === 0 || running) return;
    setRunning(true);
    setResults([]);
    const runResults: GoldenRunResult[] = [];

    for (let i = 0; i < scenarios.length; i++) {
      const scenario = scenarios[i];
      setProgress(`Running ${i + 1}/${scenarios.length}: ${scenario.id}`);

      const t0 = performance.now();
      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            model: DEFAULT_MODEL,
            messages: [
              { role: "system", content: COACHING_SYSTEM_PROMPT },
              { role: "user", content: scenario.user_message },
            ],
          }),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          const details =
            typeof err?.error === "string" ? err.error : "Chat API error";
          throw new Error(details);
        }

        const data = (await res.json()) as { content?: string };
        const assistantText =
          typeof data.content === "string" && data.content.trim()
            ? data.content.trim()
            : "";
        const latencyMs = Math.round(performance.now() - t0);
        const { pass, reasons } = scoreGoldenScenario(scenario, assistantText);

        const result: GoldenRunResult = {
          scenarioId: scenario.id,
          title: scenario.title,
          user_message: scenario.user_message,
          assistantText,
          latencyMs,
          pass,
          reasons,
        };
        runResults.push(result);
        setResults([...runResults]);

        const interactionId = `golden-${scenario.id}-${Date.now()}`;
        onAppendLog({
          id: interactionId,
          createdAt: new Date().toISOString(),
          model: DEFAULT_MODEL,
          promptVersion: PROMPT_VERSION,
          latencyMs,
          userText: `[golden-set:${scenario.id}] ${scenario.user_message}`,
          assistantText,
          eval: computeEval(assistantText),
          feedback: null,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        runResults.push({
          scenarioId: scenario.id,
          title: scenario.title,
          user_message: scenario.user_message,
          assistantText: "",
          latencyMs: 0,
          pass: false,
          reasons: [],
          error: message,
        });
        setResults([...runResults]);
      }
    }

    setProgress("");
    setRunning(false);
  };

  return (
    <div className="flex-1 p-6 flex flex-col gap-4 overflow-hidden min-h-0">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-sm font-medium text-slate-900">Golden set runner</div>
          <div className="mt-1 text-xs text-slate-500">
            Loads{" "}
            <span className="font-mono">public/evals/golden-set-v1.csv</span>.
            Replace that file with your Excel export (Save As CSV UTF-8).
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              downloadJson(
                `golden-set-results-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`,
                results
              )
            }
            disabled={results.length === 0}
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Export results
          </button>
          <button
            type="button"
            onClick={runGoldenSet}
            disabled={running || scenarios.length === 0}
            className="rounded-md bg-sky-500 px-3 py-2 text-xs font-medium text-white hover:bg-sky-600 disabled:opacity-50"
          >
            {running ? "Running…" : "Run golden set"}
          </button>
        </div>
      </div>

      {loadError && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          {loadError}
        </div>
      )}

      {!loadError && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <MiniStat label="Scenarios loaded" value={scenarios.length} />
          <MiniStat
            label="Last run pass"
            value={results.length ? `${passCount}/${results.length}` : "—"}
          />
          <MiniStat
            label="Last run fail"
            value={results.length ? failCount : "—"}
          />
        </div>
      )}

      {progress && (
        <div className="text-xs text-slate-600">{progress}</div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
        {scenarios.length === 0 && !loadError && (
          <div className="p-6 text-sm text-slate-500">Loading scenarios…</div>
        )}
        {scenarios.map((s) => {
          const result = results.find((r) => r.scenarioId === s.id);
          return (
            <div key={s.id} className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900">
                    {s.title}{" "}
                    <span className="font-mono text-xs text-slate-400">
                      ({s.id})
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-slate-500 line-clamp-2">
                    {s.user_message}
                  </div>
                </div>
                {result && (
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      result.error
                        ? "bg-rose-50 text-rose-700 border border-rose-200"
                        : result.pass
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "bg-amber-50 text-amber-800 border border-amber-200"
                    }`}
                  >
                    {result.error ? "ERROR" : result.pass ? "PASS" : "FAIL"}
                  </span>
                )}
              </div>

              {result && (
                <div className="mt-3 space-y-2">
                  {result.error ? (
                    <div className="text-xs text-rose-700">{result.error}</div>
                  ) : (
                    <>
                      <div className="rounded-md border border-slate-100 bg-slate-50 p-3 text-xs text-slate-800 whitespace-pre-wrap">
                        {result.assistantText}
                      </div>
                      {result.reasons.length > 0 && (
                        <ul className="text-xs text-amber-800 list-disc pl-4">
                          {result.reasons.map((r) => (
                            <li key={r}>{r}</li>
                          ))}
                        </ul>
                      )}
                      <div className="text-[10px] text-slate-400">
                        {result.latencyMs}ms
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}