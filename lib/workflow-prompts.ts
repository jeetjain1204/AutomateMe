import type { WorkflowIntake } from "./types";

export function buildWorkflowGenerationPrompt(intake: WorkflowIntake): string {
  return buildWorkflowGenerationPromptWithAnswers(intake, undefined, "clarify");
}

export function buildWorkflowGenerationPromptWithAnswers(
  intake: WorkflowIntake,
  clarificationAnswers?: Record<string, string>,
  mode: "clarify" | "finalize" = "clarify",
  catalogContext?: string,
): string {
  const answerLines = Object.entries(clarificationAnswers ?? {})
    .filter(([, answer]) => answer.trim().length > 0)
    .map(([id, answer]) => `- ${id}: ${answer.trim()}`)
    .join("\n");

  const clarificationInstructions =
    mode === "clarify"
      ? `If important workflow details are still ambiguous, return exactly this shape:
{
  "status": "needs_clarification",
  "intakeSummary": "string",
  "questions": [
    {
      "id": "string",
      "question": "string",
      "reason": "string",
      "placeholder": "string"
    }
  ]
}

Clarification rules:
- Ask at most 3 questions.
- Ask all questions in a single batch.
- Ask only broad, high-leverage questions that materially affect trigger, routing, branching, or the final action.
- Prefer questions like destination, timing, and fallback handling over implementation details.
- Do not ask very specific setup questions if the user's description already implies a reasonable default.
- Use the user's context aggressively before asking anything.
- Do not ask for secrets, credentials, field mappings, schema details, or low-value preferences.
- Reuse the known clarification answers and do not ask for the same thing twice.
- If you can make a reasonable assumption, do that instead of asking.`
      : `You are in finalize mode.
- Do not ask any more clarification questions.
- Do not return "needs_clarification".
- Use the user's original context plus the known clarification answers.
- If details are still missing, infer sensible defaults and record them in assumptions.`;

  return `Turn this repeated manual work into either a short clarification request or a practical n8n automation package.

Manual work:
${intake.description}

Apps or services the user mentioned:
${intake.apps?.trim() || "Not specified"}

Preferred trigger:
${intake.trigger?.trim() || "Infer a safe trigger and list it as an assumption"}

Desired output:
${intake.desiredOutput?.trim() || "Infer the expected output and list it as an assumption"}

Known clarification answers:
${answerLines || "None yet"}

Grounded n8n node catalog:
${catalogContext || "No grounded catalog excerpt was provided. Fall back to broadly compatible built-in nodes only."}

Return only a JSON object. Do not wrap it in prose. Do not use markdown unless absolutely necessary.

${clarificationInstructions}

If enough information is available, return exactly this shape:
{
  "status": "ready",
  "workflow": {
    "summary": "string",
    "assumptions": ["string"],
    "questions": ["string"],
    "nodes": [{ "name": "string", "type": "string", "purpose": "string", "setup": "string" }],
    "credentials": [{ "service": "string", "label": "string", "reason": "string" }],
    "warnings": [{ "level": "info | warning | danger", "message": "string" }],
    "workflowJson": { "name": "string", "active": false, "nodes": [], "connections": {}, "settings": {} }
  }
}

n8n workflow JSON requirements:
- Prefer the grounded catalog excerpt above over model memory.
- Use exact built-in node type names like n8n-nodes-base.scheduleTrigger.
- Match each node's typeVersion to the grounded catalog when it is provided.
- Prefer purpose-built app or trigger nodes over generic HTTP Request or Code when the catalog shows a better fit.
- Include workflow name, active false, nodes, connections, and settings.
- Keep node names unique and human-readable.
- Use placeholder credentials for services that need auth.
- Do not pretend credentials are configured.
- Avoid destructive actions unless the user explicitly asked for them; if present, add a danger warning.
- Treat the workflow as an importable starting point, not a guarantee that private APIs or credentials already exist.`;
}
