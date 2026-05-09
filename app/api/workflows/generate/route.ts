import {
  formatCatalogSelectionForPrompt,
  loadN8nNodeCatalog,
  selectRelevantCatalogNodes,
  validateWorkflowAgainstCatalog,
} from "@/lib/n8n-catalog";
import { parseWorkflowGenerationResponse } from "@/lib/model-output";
import { validateN8nWorkflow } from "@/lib/n8n-validate";
import { buildWorkflowGenerationPromptWithAnswers } from "@/lib/workflow-prompts";
import type { WorkflowIntake } from "@/lib/types";

type OpenRouterChatResponse = {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  error?: {
    message?: string;
    code?: number | string;
  };
};

type WorkflowGenerateRequest = {
  intake: WorkflowIntake;
  clarificationAnswers?: Record<string, string>;
  mode?: "clarify" | "finalize";
};

type OpenRouterErrorPayload = {
  error: string;
  detail: string;
  missingEnvVars?: string[];
  vercelEnv?: string;
  deploymentUrl?: string;
};

const DEFAULT_AI_MODEL = "deepseek/deepseek-v4-flash";

function getDeploymentContext() {
  return {
    vercelEnv: process.env.VERCEL_ENV?.trim(),
    deploymentUrl: process.env.VERCEL_URL?.trim(),
  };
}

function getMissingOpenRouterEnvVars(apiKey?: string): string[] {
  return apiKey ? [] : ["OPENROUTER_API_KEY"];
}

function buildOpenRouterConfigurationErrorPayload(
  missingEnvVars: string[],
  model: string,
): OpenRouterErrorPayload {
  const { vercelEnv, deploymentUrl } = getDeploymentContext();
  const deploymentSummary =
    vercelEnv || deploymentUrl
      ? `This request is running on Vercel${vercelEnv ? ` (${vercelEnv})` : ""}${deploymentUrl ? ` at ${deploymentUrl}` : ""}.`
      : "This request is not running with Vercel deployment metadata.";

  return {
    error: "OpenRouter is not configured.",
    detail: [
      `Missing ${missingEnvVars.join(", ")} on the server.`,
      `AI_MODEL defaults to ${model} if it is not set.`,
      deploymentSummary,
      vercelEnv === "preview"
        ? "If you added the key only to the Production environment, this preview deployment will still fail until OPENROUTER_API_KEY is also added to Preview or you open the Production domain."
        : null,
      "For local development, add the missing values to .env.local and restart the dev server.",
      "For Vercel deployments, add the missing values in Project Settings > Environment Variables for the active environment, then redeploy.",
    ]
      .filter(Boolean)
      .join(" "),
    missingEnvVars,
    vercelEnv,
    deploymentUrl,
  };
}

function parseIntake(value: unknown): WorkflowIntake | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const intake = value as Partial<WorkflowIntake>;
  if (!intake.description || intake.description.trim().length < 20) {
    return null;
  }

  return {
    description: intake.description.trim(),
    apps: intake.apps?.trim(),
    trigger: intake.trigger?.trim(),
    desiredOutput: intake.desiredOutput?.trim(),
  };
}

function parseClarificationAnswers(
  value: unknown,
): Record<string, string> | undefined {
  if (typeof value === "undefined") {
    return undefined;
  }

  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }

  const entries = Object.entries(value).filter(
    ([key, answer]) =>
      key.trim().length > 0 &&
      typeof answer === "string" &&
      answer.trim().length > 0,
  );

  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function parseRequest(value: unknown): WorkflowGenerateRequest | null {
  const wrapped = value as {
    intake?: unknown;
    clarificationAnswers?: unknown;
    mode?: unknown;
  };

  const intake = parseIntake(wrapped?.intake ?? value);
  if (!intake) {
    return null;
  }

  return {
    intake,
    clarificationAnswers: parseClarificationAnswers(wrapped?.clarificationAnswers),
    mode: wrapped?.mode === "finalize" ? "finalize" : "clarify",
  };
}

function buildOpenRouterErrorPayload(
  status: number,
  detail: string,
  model: string,
): OpenRouterErrorPayload {
  if (
    detail.includes(
      "No endpoints available matching your guardrail restrictions and data policy",
    )
  ) {
    return {
      error: "OpenRouter blocked the request before it reached the DeepSeek provider.",
      detail: [
        `This route now forces the provider to DeepSeek for ${model}, with fallbacks disabled.`,
        "Your OpenRouter API key or workspace still has privacy or guardrail settings that exclude the eligible DeepSeek endpoint.",
        "Open OpenRouter Settings > Privacy and any workspace guardrails for this API key, then make sure DeepSeek is allowed and that no key-level or workspace rule is enforcing Zero Data Retention or another provider restriction that removes DeepSeek.",
      ].join(" "),
    };
  }

  if (status === 401 || status === 403) {
    const { vercelEnv } = getDeploymentContext();

    return {
      error: "OpenRouter rejected the API key.",
      detail: [
        "Check that OPENROUTER_API_KEY is valid and active.",
        vercelEnv
          ? `This request is running in the Vercel ${vercelEnv} environment.`
          : null,
        "If this is local development, update .env.local and restart the dev server.",
      ]
        .filter(Boolean)
        .join(" "),
    };
  }

  if (status === 402) {
    return {
      error: "OpenRouter rejected the request because billing or credits are unavailable.",
      detail:
        "Add credits or enable billing for this OpenRouter account, then retry.",
    };
  }

  return {
    error: "Could not generate the workflow through OpenRouter.",
    detail,
  };
}

export async function POST(request: Request) {
  const parsedRequest = parseRequest(await request.json().catch(() => null));
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  const model = process.env.AI_MODEL?.trim() || DEFAULT_AI_MODEL;

  if (!parsedRequest) {
    return Response.json(
      {
        error:
          "Describe the repeated manual work in at least 20 characters before generating a workflow.",
      },
      { status: 400 },
    );
  }

  const missingEnvVars = getMissingOpenRouterEnvVars(apiKey);

  if (missingEnvVars.length > 0) {
    return Response.json(
      buildOpenRouterConfigurationErrorPayload(missingEnvVars, model),
      { status: 500 },
    );
  }

  try {
    const { intake, clarificationAnswers, mode } = parsedRequest;
    const catalog = await loadN8nNodeCatalog();
    const catalogContext = formatCatalogSelectionForPrompt(
      selectRelevantCatalogNodes(catalog, intake, clarificationAnswers),
    );
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
        "X-Title": "AutomateMe",
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content:
              "You are an expert n8n automation designer. Return only valid JSON for practical workflows that a user can import and adapt. Be explicit about assumptions, credentials, and risks.",
          },
          {
            role: "user",
            content: buildWorkflowGenerationPromptWithAnswers(
              intake,
              clarificationAnswers,
              mode,
              catalogContext,
            ),
          },
        ],
        provider: {
          order: ["deepseek"],
          allow_fallbacks: false,
        },
        temperature: 0.2,
      }),
    });
    const payload = (await response.json().catch(() => null)) as
      | OpenRouterChatResponse
      | null;

    if (!response.ok) {
      const detail =
        payload?.error?.message ||
        `OpenRouter returned ${response.status} ${response.statusText}`;

      return Response.json(
        buildOpenRouterErrorPayload(response.status, detail, model),
        { status: 500 },
      );
    }

    const content = payload?.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error("OpenRouter returned no message content.");
    }

    const generated = parseWorkflowGenerationResponse(content);

    if (generated.status === "needs_clarification") {
      return Response.json(generated);
    }

    const structuralValidation = validateN8nWorkflow(generated.workflow.workflowJson);
    const catalogValidation = validateWorkflowAgainstCatalog(
      generated.workflow.workflowJson,
      catalog,
    );
    const validation = {
      valid: structuralValidation.valid && catalogValidation.valid,
      issues: [...structuralValidation.issues, ...catalogValidation.issues],
    };

    return Response.json({
      status: "ready",
      workflow: {
        ...generated.workflow,
        validation,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown AI generation error";

    return Response.json(
      buildOpenRouterErrorPayload(500, message, model),
      { status: 500 },
    );
  }
}
