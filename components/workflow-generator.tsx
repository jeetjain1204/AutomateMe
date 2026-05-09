"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";

import type {
  WorkflowClarification,
  WorkflowGenerationResponse,
  WorkflowIntake,
  WorkflowPackage,
} from "@/lib/types";

const intakePresets: Array<{
  id: string;
  label: string;
  intake: WorkflowIntake;
}> = [
  {
    id: "invoice-triage",
    label: "Invoice triage",
    intake: {
      description:
        "Every morning I check Gmail for vendor invoices, copy the important fields into Google Sheets, and send a Slack message to finance if anything is missing.",
      apps: "Gmail, Google Sheets, Slack",
      trigger: "Every weekday at 9 AM",
      desiredOutput:
        "A Google Sheet row for each invoice and a Slack summary for finance.",
    },
  },
  {
    id: "lead-routing",
    label: "Lead routing",
    intake: {
      description:
        "Whenever someone submits our website lead form, I copy their name, company, email, and request details into HubSpot, then send the sales team a Slack notification so someone can follow up quickly.",
      apps: "Web forms, HubSpot, Slack",
      trigger: "When a website lead form is submitted",
      desiredOutput:
        "A new HubSpot contact with the submission details and a Slack alert in the sales channel.",
    },
  },
  {
    id: "support-digest",
    label: "Support digest",
    intake: {
      description:
        "At the end of each day, I review new Zendesk tickets, group them by issue type and urgency, and manually write a short summary in Notion for the support team to review the next morning.",
      apps: "Zendesk, Notion",
      trigger: "Every weekday at 6 PM",
      desiredOutput:
        "A Notion page with the day's ticket summary, issue categories, and urgent follow-ups.",
    },
  },
  {
    id: "content-pipeline",
    label: "Content pipeline",
    intake: {
      description:
        "When a new content idea gets approved in Airtable, I copy the title, owner, due date, and campaign notes into our Google Sheets publishing tracker and then message the marketing team in Slack.",
      apps: "Airtable, Google Sheets, Slack",
      trigger: "When an Airtable content idea status changes to approved",
      desiredOutput:
        "A new row in the publishing tracker and a Slack message with the approved content details.",
    },
  },
  {
    id: "candidate-screening",
    label: "Candidate screening",
    intake: {
      description:
        "Every time a new candidate applies through Typeform, I copy their name, email, role, resume link, and answers into a Google Sheet, then email the hiring team with a quick summary so they can review applications faster.",
      apps: "Typeform, Google Sheets, Gmail",
      trigger: "When a new Typeform application is submitted",
      desiredOutput:
        "A new applicant row in Google Sheets and an email summary sent to the hiring team.",
    },
  },
];

type RecentWorkflow = {
  id: string;
  createdAt: string;
  package: WorkflowPackage;
};

type ApiError = {
  error: string;
  detail?: string;
};

const RECENT_WORKFLOWS_STORAGE_KEY = "automateme-workflows";
const STEPS_EXPANDED_STORAGE_KEY = "automateme-steps-expanded";

function isWorkflowPackage(value: unknown): value is WorkflowPackage {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as WorkflowPackage).summary === "string" &&
    typeof (value as WorkflowPackage).workflowJson === "object" &&
    typeof (value as WorkflowPackage).validation === "object"
  );
}

function isWorkflowGenerationResponse(
  value: unknown,
): value is WorkflowGenerationResponse {
  if (
    typeof value !== "object" ||
    value === null ||
    typeof (value as { status?: unknown }).status !== "string"
  ) {
    return false;
  }

  if ((value as { status: string }).status === "needs_clarification") {
    return (
      typeof (value as WorkflowClarification).intakeSummary === "string" &&
      Array.isArray((value as WorkflowClarification).questions)
    );
  }

  if ((value as { status: string }).status === "ready") {
    return isWorkflowPackage((value as { workflow?: unknown }).workflow);
  }

  return false;
}

function workflowFileName(workflow: WorkflowPackage) {
  return `${workflow.workflowJson.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "") || "n8n-workflow"}.json`;
}

function warningTone(level: WorkflowPackage["warnings"][number]["level"]) {
  if (level === "danger") return "bg-alert-red/12 text-paper-white";
  if (level === "warning") return "bg-sunny-yellow/14 text-paper-white";
  return "bg-blue-frost/10 text-paper-white";
}

function SurfaceLabel({
  children,
  tone = "default",
}: {
  children: React.ReactNode;
  tone?: "default" | "accent";
}) {
  return (
    <span
      className={`inline-flex shrink-0 rounded-full px-2.5 py-0.5 text-xs ${
        tone === "accent"
          ? "bg-blue-frost/12 text-blue-frost"
          : "bg-white/6 text-paper-white/60"
      }`}
    >
      {children}
    </span>
  );
}

function FieldShell({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`workspace-field rounded-[10px] ${className}`}>{children}</div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <span className="mb-2 block text-sm font-medium text-paper-white/70">
      {children}
    </span>
  );
}

export function WorkflowGenerator() {
  const [intake, setIntake] = useState<WorkflowIntake>({
    description: "",
    apps: "",
    trigger: "",
    desiredOutput: "",
  });
  const [workflow, setWorkflow] = useState<WorkflowPackage | null>(null);
  const [clarification, setClarification] =
    useState<WorkflowClarification | null>(null);
  const [clarificationAnswers, setClarificationAnswers] = useState<
    Record<string, string>
  >({});
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<string | null>(null);
  const [isStepsExpanded, setIsStepsExpanded] = useState(false);

  const workflowJson = useMemo(
    () => (workflow ? JSON.stringify(workflow.workflowJson, null, 2) : ""),
    [workflow],
  );

  const view = isGenerating
    ? "generating"
    : workflow
      ? "result"
      : clarification
        ? "clarify"
        : "intake";

  const progressStep =
    view === "result"
      ? 5
      : view === "clarify"
        ? 3
        : view === "generating"
          ? clarification
            ? 4
            : 2
          : 1;
  const progressPct =
    view === "result"
      ? 100
      : view === "clarify"
        ? 60
        : view === "generating" && Boolean(clarification)
          ? 80
          : view === "generating"
            ? 40
            : 20;
  const progressLabel =
    view === "result"
      ? "Export"
      : view === "clarify"
        ? "Clarify"
        : view === "generating"
          ? clarification
            ? "Generating"
            : "Analyzing"
          : "Describe";

  const clarificationComplete = clarification
    ? clarification.questions.every(
        (q) => clarificationAnswers[q.id]?.trim().length > 0,
      )
    : true;

  useEffect(() => {
    queueMicrotask(() => {
      const stored = window.localStorage.getItem(RECENT_WORKFLOWS_STORAGE_KEY);
      if (stored) {
        try {
          JSON.parse(stored);
        } catch {
          window.localStorage.removeItem(RECENT_WORKFLOWS_STORAGE_KEY);
        }
      }

      const storedStepsPreference = window.localStorage.getItem(
        STEPS_EXPANDED_STORAGE_KEY,
      );
      if (storedStepsPreference === "true") {
        setIsStepsExpanded(true);
      }
    });
  }, []);

  function saveRecent(nextWorkflow: WorkflowPackage) {
    const entry: RecentWorkflow = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      package: nextWorkflow,
    };
    const stored = window.localStorage.getItem(RECENT_WORKFLOWS_STORAGE_KEY);
    const current: RecentWorkflow[] = stored
      ? ((JSON.parse(stored) as RecentWorkflow[]) ?? [])
      : [];
    window.localStorage.setItem(
      RECENT_WORKFLOWS_STORAGE_KEY,
      JSON.stringify([entry, ...current].slice(0, 5)),
    );
  }

  function resetGeneratedState() {
    setWorkflow(null);
    setClarification(null);
    setClarificationAnswers({});
    setError(null);
    setCopyState(null);
  }

  function startOver() {
    setIntake({ description: "", apps: "", trigger: "", desiredOutput: "" });
    resetGeneratedState();
  }

  function modifyInputs() {
    resetGeneratedState();
  }

  function updateIntakeField<K extends keyof WorkflowIntake>(
    field: K,
    value: WorkflowIntake[K],
  ) {
    setIntake((current) => ({ ...current, [field]: value }));
    setError(null);
    setCopyState(null);
    if (workflow || clarification) {
      setWorkflow(null);
      setClarification(null);
      setClarificationAnswers({});
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setCopyState(null);

    if (
      clarification &&
      clarification.questions.some((q) => !clarificationAnswers[q.id]?.trim())
    ) {
      setError("Answer all questions so the workflow can be finalized.");
      return;
    }

    setIsGenerating(true);

    try {
      const response = await fetch("/api/workflows/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intake,
          clarificationAnswers:
            clarification && Object.keys(clarificationAnswers).length > 0
              ? clarificationAnswers
              : undefined,
          mode: clarification ? "finalize" : "clarify",
        }),
      });
      const payload = (await response.json()) as unknown;

      if (!response.ok) {
        const apiError = payload as ApiError;
        throw new Error(
          [apiError.error, apiError.detail].filter(Boolean).join(" "),
        );
      }

      if (!isWorkflowGenerationResponse(payload)) {
        throw new Error("The generator returned an unexpected response shape.");
      }

      if (payload.status === "needs_clarification") {
        setWorkflow(null);
        setClarification(payload);
        setClarificationAnswers((current) =>
          Object.fromEntries(
            payload.questions.map((q) => [q.id, current[q.id] ?? ""]),
          ),
        );
      } else {
        setWorkflow(payload.workflow);
        setClarification(null);
        setClarificationAnswers({});
        saveRecent(payload.workflow);
      }
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Something went wrong while generating the workflow.",
      );
    } finally {
      setIsGenerating(false);
    }
  }

  async function copyJson() {
    if (!workflowJson) return;
    try {
      await navigator.clipboard.writeText(workflowJson);
      setCopyState("Copied to clipboard.");
    } catch {
      setError("Clipboard access failed. Download the JSON file instead.");
    }
  }

  function downloadJson() {
    if (!workflow) return;
    const blob = new Blob([workflowJson], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = workflowFileName(workflow);
    link.click();
    URL.revokeObjectURL(url);
  }

  function applyPreset(nextIntake: WorkflowIntake) {
    setIntake(nextIntake);
    resetGeneratedState();
  }

  function toggleStepsExpanded() {
    setIsStepsExpanded((current) => {
      const nextValue = !current;
      window.localStorage.setItem(STEPS_EXPANDED_STORAGE_KEY, String(nextValue));
      return nextValue;
    });
  }

  return (
    <div className="flex h-[100dvh] flex-col">

      {/* ── Progress strip ── */}
      <div className="sticky top-0 z-20 shrink-0 px-4 pt-4 pb-3 sm:px-6">
        <div className="mx-auto max-w-2xl">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs text-paper-white/36">
              Step {progressStep} of 5
            </span>
            <span className="text-xs font-medium text-paper-white/56">
              {progressLabel}
            </span>
          </div>
          <div className="h-[2px] rounded-full bg-white/[0.07]">
            <div
              className="h-full rounded-full bg-blue-frost transition-[width] duration-500 ease-out"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* ── Content ── */}
      <main className="flex-1 overflow-auto">
        <div className="mx-auto max-w-2xl px-4 pb-12 pt-6 sm:px-6">

          {/* INTAKE */}
          {view === "intake" && (
            <div className="space-y-6">
              <div className="space-y-2 text-center">
                <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-paper-white">
                  AutomateMe
                </h1>
                <p className="text-sm leading-6 text-paper-white/50">
                  Describe a repeated manual process and get a ready-to-import n8n workflow with a blueprint, credentials, and validated JSON.
                </p>
              </div>

              <hr className="border-white/[0.07]" />

              {/* Preset pills */}
              <div className="flex flex-wrap justify-center gap-2">
                {intakePresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset.intake)}
                    className="rounded-full border border-white/[0.1] px-3 py-1.5 text-xs text-paper-white/54 transition-colors hover:border-white/[0.22] hover:text-paper-white"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <Label>Describe the manual work</Label>
                  <FieldShell>
                    <textarea
                      value={intake.description}
                      onChange={(e) =>
                        updateIntakeField("description", e.target.value)
                      }
                      minLength={20}
                      required
                      rows={7}
                      className="w-full resize-none bg-transparent px-4 py-4 text-sm leading-7 text-paper-white outline-none placeholder:text-paper-white/22"
                      placeholder="Every morning I open Gmail, find invoice emails, copy vendor, date, and amount into a sheet, then notify finance when something is missing."
                    />
                  </FieldShell>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label>Apps & services</Label>
                    <FieldShell>
                      <input
                        value={intake.apps}
                        onChange={(e) => updateIntakeField("apps", e.target.value)}
                        className="w-full bg-transparent px-4 py-3 text-sm text-paper-white outline-none placeholder:text-paper-white/22"
                        placeholder="Gmail, Sheets, Slack"
                      />
                    </FieldShell>
                  </div>

                  <div>
                    <Label>Trigger</Label>
                    <FieldShell>
                      <input
                        value={intake.trigger}
                        onChange={(e) =>
                          updateIntakeField("trigger", e.target.value)
                        }
                        className="w-full bg-transparent px-4 py-3 text-sm text-paper-white outline-none placeholder:text-paper-white/22"
                        placeholder="Every weekday at 9 AM"
                      />
                    </FieldShell>
                  </div>
                </div>

                <div>
                  <Label>Desired output</Label>
                  <FieldShell>
                    <input
                      value={intake.desiredOutput}
                      onChange={(e) =>
                        updateIntakeField("desiredOutput", e.target.value)
                      }
                      className="w-full bg-transparent px-4 py-3 text-sm text-paper-white outline-none placeholder:text-paper-white/22"
                      placeholder="A Slack summary, updated CRM row, daily digest"
                    />
                  </FieldShell>
                </div>

                {error && (
                  <div className="rounded-[10px] bg-alert-red/10 px-4 py-3 text-sm leading-6 text-paper-white">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isGenerating}
                  className="w-full rounded-[8px] bg-action-indigo py-3 text-sm font-medium text-paper-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Analyze workflow
                </button>
              </form>
            </div>
          )}

          {/* GENERATING */}
          {view === "generating" && (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="mb-5 flex items-center justify-center gap-1.5">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="float-dot h-1.5 w-1.5 rounded-full bg-blue-frost/70"
                    style={{ animationDelay: `${i * 140}ms` }}
                  />
                ))}
              </div>
              <p className="text-sm font-medium text-paper-white">
                {clarification ? "Generating workflow…" : "Analyzing your process…"}
              </p>
              <p className="mt-1.5 text-xs text-paper-white/40">
                {clarification
                  ? "Building the blueprint, credentials, and importable JSON."
                  : "Mapping the steps and identifying what needs clarification."}
              </p>
            </div>
          )}

          {/* CLARIFY */}
          {view === "clarify" && clarification && (
            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="space-y-2 text-center">
                <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-paper-white">
                  A few details needed
                </h2>
                <p className="text-sm leading-6 text-paper-white/50">
                  {clarification.intakeSummary}
                </p>
              </div>

              <hr className="border-white/[0.07]" />

              <div className="space-y-5">
                {clarification.questions.map((question, index) => (
                  <div key={question.id}>
                    <Label>
                      {index + 1}. {question.question}
                    </Label>
                    {question.reason && (
                      <p className="mb-2 text-xs leading-5 text-paper-white/36">
                        {question.reason}
                      </p>
                    )}
                    <FieldShell>
                      <input
                        value={clarificationAnswers[question.id] ?? ""}
                        onChange={(e) =>
                          setClarificationAnswers((cur) => ({
                            ...cur,
                            [question.id]: e.target.value,
                          }))
                        }
                        required
                        className="w-full bg-transparent px-4 py-3 text-sm text-paper-white outline-none placeholder:text-paper-white/22"
                        placeholder={question.placeholder || "Add the missing detail"}
                      />
                    </FieldShell>
                  </div>
                ))}
              </div>

              {error && (
                <div className="rounded-[10px] bg-alert-red/10 px-4 py-3 text-sm leading-6 text-paper-white">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={isGenerating || !clarificationComplete}
                className="w-full rounded-[8px] bg-action-indigo py-3 text-sm font-medium text-paper-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Generate workflow
              </button>
            </form>
          )}

          {/* RESULT */}
          {view === "result" && workflow && (
            <div className="space-y-6 pb-4">
              <div className="space-y-2 text-center">
                <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-paper-white">
                  Workflow ready
                </h2>
                <p className="text-sm leading-6 text-paper-white/50">{workflow.summary}</p>
              </div>

              <hr className="border-white/[0.07]" />

              {/* Steps */}
              <div className="mt-8 space-y-3">
                <button
                  type="button"
                  onClick={toggleStepsExpanded}
                  aria-expanded={isStepsExpanded}
                  className="flex w-full items-center justify-between gap-3 rounded-[10px] px-1 py-1 text-left"
                >
                  <div>
                    <p className="text-xs font-medium text-paper-white/40">Steps</p>
                    <p className="mt-0.5 text-sm text-paper-white/56">
                      {workflow.nodes.length} workflow step{workflow.nodes.length === 1 ? "" : "s"}
                    </p>
                  </div>
                  <span className="text-xs font-medium text-paper-white/34">
                    {isStepsExpanded ? "Collapse" : "Expand"}
                  </span>
                </button>

                {isStepsExpanded && (
                  <div className="space-y-px overflow-hidden rounded-xl">
                    {workflow.nodes.map((node, i) => (
                      <div
                        key={`${node.name}-${i}`}
                        className="workspace-soft px-4 py-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs text-paper-white/36">Step {i + 1}</p>
                            <p className="mt-0.5 text-sm font-medium text-paper-white">
                              {node.name}
                            </p>
                          </div>
                          <SurfaceLabel tone="accent">{node.type}</SurfaceLabel>
                        </div>
                        <p className="mt-2 text-sm leading-6 text-paper-white/56">
                          {node.purpose}
                        </p>
                        {node.setup && (
                          <p className="mt-1.5 text-xs text-paper-white/34">
                            Setup: {node.setup}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Export */}
              <div className="space-y-3">
                <p className="text-xs font-medium text-paper-white/40">Export</p>
                <div
                  className={`rounded-[10px] px-4 py-3 text-sm leading-6 ${
                    workflow.validation.valid
                      ? "bg-team-teal/10 text-paper-white/80"
                      : "bg-sunny-yellow/14 text-paper-white/80"
                  }`}
                >
                  {workflow.validation.valid
                    ? "Basic validation passed."
                    : workflow.validation.issues.join(" ")}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={copyJson}
                    className="workspace-soft rounded-[8px] py-2.5 text-sm text-paper-white/80 hover:text-paper-white"
                  >
                    Copy JSON
                  </button>
                  <button
                    type="button"
                    onClick={downloadJson}
                    className="rounded-[8px] bg-action-indigo py-2.5 text-sm font-medium text-paper-white transition-opacity hover:opacity-90"
                  >
                    Download
                  </button>
                </div>
                {copyState && (
                  <p className="text-xs text-blue-frost">{copyState}</p>
                )}
                <pre className="workspace-soft max-h-52 overflow-auto rounded-[10px] p-4 text-xs leading-6 text-blue-frost">
                  {workflowJson}
                </pre>
              </div>

              {/* Credentials + warnings */}
              {(workflow.credentials.length > 0 ||
                workflow.warnings.length > 0) && (
                <div className="mt-8 space-y-2">
                  <p className="text-xs font-medium text-paper-white/40">
                    Setup notes
                  </p>
                  {workflow.credentials.map((c) => (
                    <div
                      key={`${c.service}-${c.label}`}
                      className="workspace-soft rounded-[10px] p-3"
                    >
                      <p className="text-sm text-paper-white">{c.label}</p>
                      <p className="mt-0.5 text-xs leading-5 text-paper-white/50">
                        {c.service}: {c.reason}
                      </p>
                    </div>
                  ))}
                  {workflow.warnings.map((w, i) => (
                    <p
                      key={i}
                      className={`rounded-[10px] p-3 text-sm leading-6 ${warningTone(w.level)}`}
                    >
                      <span className="text-xs font-semibold uppercase tracking-wide">
                        {w.level}
                      </span>{" "}
                      {w.message}
                    </p>
                  ))}
                </div>
              )}

              {/* Actions */}
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={startOver}
                  className="flex-1 rounded-[8px] border border-white/[0.1] py-3 text-sm text-paper-white/56 transition-colors hover:border-white/[0.18] hover:text-paper-white"
                >
                  Start over
                </button>
                <button
                  type="button"
                  onClick={modifyInputs}
                  className="flex-1 rounded-[8px] bg-action-indigo py-3 text-sm font-medium text-paper-white transition-opacity hover:opacity-90"
                >
                  Modify inputs
                </button>
              </div>
            </div>
          )}

        </div>
      </main>
    </div>
  );
}
