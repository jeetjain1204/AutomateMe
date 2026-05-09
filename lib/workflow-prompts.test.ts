import { describe, expect, it } from "vitest";

import {
  buildWorkflowGenerationPrompt,
  buildWorkflowGenerationPromptWithAnswers,
} from "./workflow-prompts";

describe("buildWorkflowGenerationPrompt", () => {
  it("includes the user's manual task, clarification mode, and n8n safety constraints", () => {
    const prompt = buildWorkflowGenerationPrompt({
      description:
        "Every morning I copy Stripe payments into a Google Sheet and post a Slack summary.",
      apps: "Stripe, Google Sheets, Slack",
      trigger: "Weekdays at 9 AM",
      desiredOutput: "A Slack message with payment totals",
    });

    expect(prompt).toContain("Every morning I copy Stripe payments");
    expect(prompt).toContain("Stripe, Google Sheets, Slack");
    expect(prompt).toContain("Weekdays at 9 AM");
    expect(prompt).toContain('"status": "needs_clarification"');
    expect(prompt).toContain('"status": "ready"');
    expect(prompt).toContain("Ask all questions in a single batch.");
    expect(prompt).toContain("If you can make a reasonable assumption, do that instead of asking.");
    expect(prompt).toContain("placeholder credentials");
    expect(prompt).toContain("n8n workflow JSON");
    expect(prompt).toContain("Do not pretend credentials are configured");
  });

  it("includes prior clarification answers when available", () => {
    const prompt = buildWorkflowGenerationPromptWithAnswers(
      {
        description:
          "Triage support emails and create follow-up tasks for billing issues.",
      },
      {
        trigger_window: "Every weekday at 8 AM",
        billing_destination: "Create tasks in Linear for the finance team",
      },
    );

    expect(prompt).toContain("trigger_window: Every weekday at 8 AM");
    expect(prompt).toContain(
      "billing_destination: Create tasks in Linear for the finance team",
    );
    expect(prompt).toContain("do not ask for the same thing twice");
  });

  it("forces generation instead of more questions in finalize mode", () => {
    const prompt = buildWorkflowGenerationPromptWithAnswers(
      {
        description:
          "Check email for invoices, log them, and notify finance if something is missing.",
      },
      {
        timing: "Every weekday morning",
      },
      "finalize",
    );

    expect(prompt).toContain("You are in finalize mode.");
    expect(prompt).toContain('Do not return "needs_clarification".');
    expect(prompt).toContain("infer sensible defaults and record them in assumptions");
  });
});
