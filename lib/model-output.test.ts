import { describe, expect, it } from "vitest";

import {
  parseGeneratedWorkflowPackage,
  parseWorkflowGenerationResponse,
} from "./model-output";

describe("parseGeneratedWorkflowPackage", () => {
  const generated = {
    summary: "Checks invoices and posts a finance summary.",
    assumptions: ["Invoices arrive by email."],
    questions: [],
    nodes: [
      {
        name: "Every Morning",
        type: "Schedule Trigger",
        purpose: "Runs the workflow each weekday morning.",
      },
    ],
    credentials: [
      {
        service: "Gmail",
        label: "Gmail OAuth",
        reason: "Read invoice emails.",
      },
    ],
    warnings: [{ level: "warning", message: "Review invoices before paying." }],
    workflowJson: {
      name: "Invoice triage",
      active: false,
      nodes: [
        {
          id: "schedule",
          name: "Every Morning",
          type: "n8n-nodes-base.scheduleTrigger",
          typeVersion: 1,
          position: [0, 0],
          parameters: {},
        },
      ],
      connections: {},
      settings: {},
    },
  };

  it("parses a raw JSON object from model text", () => {
    expect(parseGeneratedWorkflowPackage(JSON.stringify(generated))).toEqual(
      generated,
    );
  });

  it("parses JSON wrapped in a markdown code fence", () => {
    expect(
      parseGeneratedWorkflowPackage(
        `Here is the workflow:\n\n\`\`\`json\n${JSON.stringify(generated)}\n\`\`\``,
      ),
    ).toEqual(generated);
  });

  it("throws a useful error when required fields are missing", () => {
    expect(() => parseGeneratedWorkflowPackage("{}")).toThrow(
      "Model response did not include a complete workflow package.",
    );
  });

  it("parses a ready workflow decision", () => {
    expect(
      parseWorkflowGenerationResponse(
        JSON.stringify({
          status: "ready",
          workflow: generated,
        }),
      ),
    ).toEqual({
      status: "ready",
      workflow: generated,
    });
  });

  it("parses a clarification decision", () => {
    expect(
      parseWorkflowGenerationResponse(
        JSON.stringify({
          status: "needs_clarification",
          intakeSummary: "The workflow needs one or two routing details.",
          questions: [
            {
              id: "missing_trigger",
              question: "When should this run?",
              reason: "The trigger decides whether to use schedule or webhook nodes.",
              placeholder: "Every weekday at 8 AM",
            },
          ],
        }),
      ),
    ).toEqual({
      status: "needs_clarification",
      intakeSummary: "The workflow needs one or two routing details.",
      questions: [
        {
          id: "missing_trigger",
          question: "When should this run?",
          reason: "The trigger decides whether to use schedule or webhook nodes.",
          placeholder: "Every weekday at 8 AM",
        },
      ],
    });
  });
});
