import type {
  ClarificationQuestion,
  GeneratedWorkflowPackage,
  WorkflowClarification,
  WorkflowWarning,
} from "./types";

type WorkflowModelReadyResponse = {
  status: "ready";
  workflow: GeneratedWorkflowPackage;
};

type WorkflowModelResponse = WorkflowClarification | WorkflowModelReadyResponse;

function extractJsonObject(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1] ?? text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");

  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Model response did not contain a JSON object.");
  }

  return JSON.parse(candidate.slice(start, end + 1));
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isWarningArray(value: unknown): value is WorkflowWarning[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        typeof item === "object" &&
        item !== null &&
        ["info", "warning", "danger"].includes(
          (item as WorkflowWarning).level,
        ) &&
        typeof (item as WorkflowWarning).message === "string",
    )
  );
}

function isClarificationQuestionArray(
  value: unknown,
): value is ClarificationQuestion[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as ClarificationQuestion).id === "string" &&
        typeof (item as ClarificationQuestion).question === "string" &&
        typeof (item as ClarificationQuestion).reason === "string" &&
        (typeof (item as ClarificationQuestion).placeholder === "undefined" ||
          typeof (item as ClarificationQuestion).placeholder === "string"),
    )
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isGeneratedWorkflowPackage(
  parsed: Record<string, unknown>,
): parsed is GeneratedWorkflowPackage {
  const workflowJson = parsed.workflowJson;
  const nodes = parsed.nodes;
  const credentials = parsed.credentials;

  return (
    typeof parsed.summary === "string" &&
    isStringArray(parsed.assumptions) &&
    isStringArray(parsed.questions) &&
    Array.isArray(nodes) &&
    Array.isArray(credentials) &&
    isWarningArray(parsed.warnings) &&
    isObject(workflowJson) &&
    typeof workflowJson.name === "string" &&
    Array.isArray(workflowJson.nodes) &&
    isObject(workflowJson.connections)
  );
}

export function parseGeneratedWorkflowPackage(
  text: string,
): GeneratedWorkflowPackage {
  const parsed = extractJsonObject(text);

  if (!isObject(parsed) || !isGeneratedWorkflowPackage(parsed)) {
    throw new Error("Model response did not include a complete workflow package.");
  }

  return parsed;
}

export function parseWorkflowGenerationResponse(
  text: string,
): WorkflowModelResponse {
  const parsed = extractJsonObject(text);

  if (!isObject(parsed) || typeof parsed.status !== "string") {
    throw new Error("Model response did not include a valid workflow decision.");
  }

  if (parsed.status === "needs_clarification") {
    if (
      typeof parsed.intakeSummary !== "string" ||
      !isClarificationQuestionArray(parsed.questions)
    ) {
      throw new Error(
        "Model response did not include a complete clarification request.",
      );
    }

    return parsed as WorkflowClarification;
  }

  if (parsed.status === "ready") {
    if (!isObject(parsed.workflow) || !isGeneratedWorkflowPackage(parsed.workflow)) {
      throw new Error("Model response did not include a complete workflow package.");
    }

    return {
      status: "ready",
      workflow: parsed.workflow,
    };
  }

  throw new Error("Model response did not include a valid workflow decision.");
}

export function isWorkflowGenerationResponse(
  value: unknown,
): value is WorkflowModelResponse {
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
      isClarificationQuestionArray(
        (value as WorkflowClarification).questions,
      )
    );
  }

  if ((value as { status: string }).status === "ready") {
    const workflow = (value as { workflow?: unknown }).workflow;
    return isObject(workflow) && isGeneratedWorkflowPackage(workflow);
  }

  return false;
}
