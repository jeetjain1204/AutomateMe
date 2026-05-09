import { describe, expect, it } from "vitest";

import {
  buildCatalogNode,
  formatCatalogSelectionForPrompt,
  selectRelevantCatalogNodes,
  validateWorkflowAgainstCatalog,
} from "./n8n-catalog";

describe("n8n catalog helpers", () => {
  const gmail = buildCatalogNode({
    name: "gmail",
    displayName: "Gmail",
    description: "Consume the Gmail API",
    group: ["transform"],
    defaultVersion: 2.2,
    version: [1, 2, 2.1, 2.2],
    credentials: [{ name: "gmailOAuth2Api", required: true }],
    properties: [
      {
        name: "resource",
        displayName: "Resource",
        type: "options",
        options: [{ name: "Message", value: "message" }],
      },
      {
        name: "operation",
        displayName: "Operation",
        type: "options",
        displayOptions: { show: { resource: ["message"] } },
        options: [{ name: "Send", value: "send" }],
      },
      {
        name: "to",
        displayName: "To",
        type: "string",
        required: true,
        description: "Recipient email address",
        displayOptions: { show: { resource: ["message"], operation: ["send"] } },
      },
    ],
    codex: {
      categories: ["Communication"],
      alias: ["email"],
      resources: {
        primaryDocumentation: [{ url: "https://docs.example.com/gmail" }],
      },
    },
    builderHint: {
      relatedNodes: [
        {
          nodeType: "n8n-nodes-base.gmailTrigger",
          relationHint: "Use the trigger node when polling inbox changes.",
        },
      ],
    },
  });

  const slack = buildCatalogNode({
    name: "slack",
    displayName: "Slack",
    description: "Consume Slack API",
    group: ["output"],
    defaultVersion: 2.4,
    version: [1, 2, 2.4],
    credentials: [{ name: "slackApi", required: true }],
    properties: [
      {
        name: "resource",
        displayName: "Resource",
        type: "options",
        options: [{ name: "Message", value: "message" }],
      },
      {
        name: "operation",
        displayName: "Operation",
        type: "options",
        displayOptions: { show: { resource: ["message"] } },
        options: [{ name: "Post", value: "post" }],
      },
      {
        name: "channel",
        displayName: "Channel",
        type: "string",
        required: true,
        description: "Channel destination",
        displayOptions: { show: { resource: ["message"], operation: ["post"] } },
      },
    ],
    codex: {
      categories: ["Communication"],
      alias: ["chat"],
    },
  });

  const schedule = buildCatalogNode({
    name: "scheduleTrigger",
    displayName: "Schedule Trigger",
    description: "Runs the workflow on a schedule",
    group: ["trigger"],
    version: 1.1,
    defaultVersion: 1.1,
    properties: [],
  });

  const catalog = {
    nodes: [gmail, slack, schedule],
    byType: new Map([
      [gmail.type, gmail],
      [slack.type, slack],
      [schedule.type, schedule],
    ]),
  };

  it("extracts operations and required fields from node definitions", () => {
    expect(gmail.operationsByResource).toEqual({
      message: ["send"],
    });
    expect(gmail.requiredFieldsByAction["message.send"]).toEqual([
      "To: Recipient email address",
    ]);
  });

  it("selects relevant nodes for a workflow description", () => {
    const selection = selectRelevantCatalogNodes(catalog, {
      description: "Every morning check Gmail and send a Slack summary",
      apps: "Gmail, Slack",
    });

    expect(selection.nodes.map((node) => node.type)).toContain(gmail.type);
    expect(selection.nodes.map((node) => node.type)).toContain(slack.type);
    expect(selection.nodes.map((node) => node.type)).toContain(schedule.type);
  });

  it("formats the grounded catalog excerpt for the prompt", () => {
    const text = formatCatalogSelectionForPrompt({
      totalNodes: catalog.nodes.length,
      nodes: [gmail, slack],
    });

    expect(text).toContain("Official built-in n8n catalog loaded locally");
    expect(text).toContain(gmail.type);
    expect(text).toContain("resources and operations");
  });

  it("validates node types, versions, and resource-operation pairs against the catalog", () => {
    expect(
      validateWorkflowAgainstCatalog(
        {
          name: "Daily comms",
          nodes: [
            {
              name: "Email customer",
              type: gmail.type,
              typeVersion: 2.2,
              position: [0, 0],
              parameters: {
                resource: "message",
                operation: "send",
              },
            },
            {
              name: "Notify team",
              type: slack.type,
              typeVersion: 999,
              position: [250, 0],
              parameters: {
                resource: "message",
                operation: "archive",
              },
            },
          ],
          connections: {},
        },
        catalog,
      ),
    ).toEqual({
      valid: false,
      issues: [
        "Notify team uses typeVersion 999, but n8n-nodes-base.slack supports 1, 2, 2.4.",
        "Notify team uses message.archive, but Slack supports post for message.",
      ],
    });
  });

  it("can preserve an explicit instance node type without forcing the built-in prefix", () => {
    const instanceNode = buildCatalogNode(
      {
        name: "customWeather",
        displayName: "Weather Pro",
        description: "Community weather node",
        version: 1,
      },
      {
        explicitType: "@acme/n8n-nodes-weather.weatherPro",
        defaultPrefix: undefined,
      },
    );

    expect(instanceNode.type).toBe("@acme/n8n-nodes-weather.weatherPro");
    expect(instanceNode.shortName).toBe("weatherPro");
  });
});
