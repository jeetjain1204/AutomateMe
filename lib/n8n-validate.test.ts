import { describe, expect, it } from "vitest";

import { validateN8nWorkflow } from "./n8n-validate";

describe("validateN8nWorkflow", () => {
  it("accepts a minimal connected n8n workflow", () => {
    const workflow = {
      name: "Daily invoice triage",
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
        {
          id: "summary",
          name: "Build Summary",
          type: "n8n-nodes-base.set",
          typeVersion: 3,
          position: [260, 0],
          parameters: {},
        },
      ],
      connections: {
        "Every Morning": {
          main: [[{ node: "Build Summary", type: "main", index: 0 }]],
        },
      },
      settings: {},
    };

    expect(validateN8nWorkflow(workflow)).toEqual({
      valid: true,
      issues: [],
    });
  });

  it("reports duplicate node names and broken connections", () => {
    const workflow = {
      name: "Broken workflow",
      nodes: [
        {
          id: "a",
          name: "Check Gmail",
          type: "n8n-nodes-base.gmail",
          typeVersion: 2,
          position: [0, 0],
          parameters: {},
        },
        {
          id: "b",
          name: "Check Gmail",
          type: "n8n-nodes-base.slack",
          typeVersion: 2,
          position: [260, 0],
          parameters: {},
        },
      ],
      connections: {
        "Check Gmail": {
          main: [[{ node: "Missing Node", type: "main", index: 0 }]],
        },
      },
    };

    expect(validateN8nWorkflow(workflow)).toEqual({
      valid: false,
      issues: [
        "Node names must be unique: Check Gmail appears more than once.",
        "Connection from Check Gmail points to missing node Missing Node.",
      ],
    });
  });
});
