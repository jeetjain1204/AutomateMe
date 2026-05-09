import type { N8nWorkflow, ValidationResult } from "./types";

function isWorkflow(value: unknown): value is N8nWorkflow {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { name?: unknown }).name === "string" &&
    Array.isArray((value as { nodes?: unknown }).nodes) &&
    typeof (value as { connections?: unknown }).connections === "object" &&
    (value as { connections?: unknown }).connections !== null
  );
}

export function validateN8nWorkflow(value: unknown): ValidationResult {
  if (!isWorkflow(value)) {
    return {
      valid: false,
      issues: ["Workflow must include a name, nodes array, and connections object."],
    };
  }

  const issues: string[] = [];
  const nodeNames = new Set<string>();
  const duplicateNames = new Set<string>();

  for (const node of value.nodes) {
    if (nodeNames.has(node.name)) {
      duplicateNames.add(node.name);
    }
    nodeNames.add(node.name);
  }

  for (const name of duplicateNames) {
    issues.push(`Node names must be unique: ${name} appears more than once.`);
  }

  for (const [sourceName, connection] of Object.entries(value.connections)) {
    if (!nodeNames.has(sourceName)) {
      issues.push(`Connection source ${sourceName} does not match any node.`);
    }

    for (const group of connection.main ?? []) {
      for (const target of group) {
        if (!nodeNames.has(target.node)) {
          issues.push(
            `Connection from ${sourceName} points to missing node ${target.node}.`,
          );
        }
      }
    }
  }

  return {
    valid: issues.length === 0,
    issues,
  };
}
