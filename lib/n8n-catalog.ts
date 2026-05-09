import fs from "node:fs/promises";
import path from "node:path";

import type { N8nWorkflow, ValidationResult, WorkflowIntake } from "./types";

type Primitive = string | number | boolean;

type RawNodeOption = {
  name?: string;
  value?: Primitive;
  description?: string;
  action?: string;
};

type RawNodeProperty = {
  displayName?: string;
  name?: string;
  type?: string;
  required?: boolean;
  description?: string;
  default?: unknown;
  placeholder?: string;
  options?: Array<RawNodeOption | RawNodeProperty>;
  displayOptions?: {
    show?: Record<string, Primitive[]>;
  };
};

type RawNodeCredential = {
  name: string;
  required?: boolean;
};

type RawCodexResource = {
  url?: string;
};

type RawNodeDefinition = {
  displayName?: string;
  name: string;
  group?: string[];
  version?: number | number[];
  defaultVersion?: number;
  description?: string;
  inputs?: string[];
  outputs?: string[];
  usableAsTool?: boolean;
  credentials?: RawNodeCredential[];
  properties?: RawNodeProperty[];
  schemaPath?: string;
  builderHint?: {
    relatedNodes?: Array<{
      nodeType?: string;
      relationHint?: string;
    }>;
  };
  codex?: {
    node?: string;
    categories?: string[];
    alias?: string[];
    resources?: {
      primaryDocumentation?: RawCodexResource[];
      credentialDocumentation?: RawCodexResource[];
    };
  };
};

type KnownNodeRecord = Record<
  string,
  {
    className?: string;
    sourcePath?: string;
  }
>;

type CatalogOutputSchema = {
  action: string;
  keys: string[];
};

export type N8nCatalogNode = {
  type: string;
  shortName: string;
  displayName: string;
  description: string;
  groups: string[];
  categories: string[];
  aliases: string[];
  credentials: string[];
  defaultVersion: number;
  availableVersions: number[];
  usableAsTool: boolean;
  documentationUrls: string[];
  credentialDocumentationUrls: string[];
  resources: string[];
  operationsByResource: Record<string, string[]>;
  requiredFieldsByAction: Record<string, string[]>;
  builderHints: string[];
  outputSchemas: CatalogOutputSchema[];
  sourcePath?: string;
  searchText: string;
};

export type N8nNodeCatalog = {
  nodes: N8nCatalogNode[];
  byType: Map<string, N8nCatalogNode>;
};

export type N8nCatalogSelection = {
  totalNodes: number;
  nodes: N8nCatalogNode[];
};

type BuildCatalogNodeOptions = {
  defaultPrefix?: string;
  sourcePath?: string;
  outputSchemas?: CatalogOutputSchema[];
  explicitType?: string;
};

const CATALOG_PATH = path.join(
  process.cwd(),
  "node_modules",
  "n8n-nodes-base",
  "dist",
  "types",
  "nodes.json",
);

const KNOWN_NODES_PATH = path.join(
  process.cwd(),
  "node_modules",
  "n8n-nodes-base",
  "dist",
  "known",
  "nodes.json",
);

const CORE_NODE_TYPES = [
  "n8n-nodes-base.scheduleTrigger",
  "n8n-nodes-base.webhook",
  "n8n-nodes-base.httpRequest",
  "n8n-nodes-base.if",
  "n8n-nodes-base.switch",
  "n8n-nodes-base.merge",
  "n8n-nodes-base.set",
  "n8n-nodes-base.code",
  "n8n-nodes-base.wait",
];

let catalogPromise: Promise<N8nNodeCatalog> | null = null;

function toArray<T>(value: T | T[] | undefined): T[] {
  if (typeof value === "undefined") {
    return [];
  }

  return Array.isArray(value) ? value : [value];
}

function uniqueStrings(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value && value.trim())))]
    .map((value) => value.trim());
}

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function tokenize(value: string): string[] {
  return normalizeToken(value)
    .split(/\s+/)
    .filter((token) => token.length >= 3);
}

function readOptionValues(property: RawNodeProperty | undefined, field: string): string[] {
  const values = property?.displayOptions?.show?.[field];
  if (!values) {
    return [];
  }

  return values.map((value) => String(value));
}

function describeProperty(property: RawNodeProperty): string {
  const label = property.displayName || property.name || "field";
  if (property.description) {
    return `${label}: ${property.description}`;
  }

  return label;
}

function versionNumbers(definition: RawNodeDefinition): number[] {
  const versions = toArray(definition.version);
  const normalized = versions.filter(
    (value): value is number => typeof value === "number" && !Number.isNaN(value),
  );

  if (
    typeof definition.defaultVersion === "number" &&
    !normalized.includes(definition.defaultVersion)
  ) {
    normalized.push(definition.defaultVersion);
  }

  if (normalized.length === 0 && typeof definition.defaultVersion === "number") {
    return [definition.defaultVersion];
  }

  return normalized.sort((left, right) => left - right);
}

function buildOperationsByResource(
  definition: RawNodeDefinition,
): Record<string, string[]> {
  const properties = definition.properties ?? [];
  const resourceProperty = properties.find((property) => property.name === "resource");
  const operationProperties = properties.filter((property) => property.name === "operation");
  const resourceValues = (resourceProperty?.options ?? [])
    .map((option) => String((option as RawNodeOption).value ?? ""))
    .filter(Boolean);

  if (operationProperties.length === 0) {
    return {};
  }

  const operationsByResource: Record<string, Set<string>> = {};
  for (const operationProperty of operationProperties) {
    for (const option of operationProperty.options ?? []) {
      const operation = String((option as RawNodeOption).value ?? "");
      if (!operation) {
        continue;
      }

      const supportedResources = readOptionValues(operationProperty, "resource");
      const resources = supportedResources.length > 0 ? supportedResources : resourceValues;
      const finalResources = resources.length > 0 ? resources : ["default"];

      for (const resource of finalResources) {
        operationsByResource[resource] ??= new Set<string>();
        operationsByResource[resource].add(operation);
      }
    }
  }

  return Object.fromEntries(
    Object.entries(operationsByResource).map(([resource, operations]) => [
      resource,
      [...operations].sort(),
    ]),
  );
}

function buildRequiredFieldsByAction(
  definition: RawNodeDefinition,
  operationsByResource: Record<string, string[]>,
): Record<string, string[]> {
  const properties = definition.properties ?? [];
  const actionMap: Record<string, Set<string>> = {};

  for (const property of properties) {
    if (!property.required || !property.name) {
      continue;
    }

    if (property.name === "resource" || property.name === "operation") {
      continue;
    }

    const resources = readOptionValues(property, "resource");
    const operations = readOptionValues(property, "operation");

    if (resources.length === 0 && operations.length === 0) {
      continue;
    }

    const finalResources = resources.length > 0 ? resources : Object.keys(operationsByResource);
    for (const resource of finalResources) {
      const validOperations =
        operations.length > 0
          ? operations
          : (operationsByResource[resource] ?? []);

      if (validOperations.length === 0) {
        const fallbackKey = `${resource}.*`;
        actionMap[fallbackKey] ??= new Set<string>();
        actionMap[fallbackKey].add(describeProperty(property));
        continue;
      }

      for (const operation of validOperations) {
        const key = `${resource}.${operation}`;
        actionMap[key] ??= new Set<string>();
        actionMap[key].add(describeProperty(property));
      }
    }
  }

  return Object.fromEntries(
    Object.entries(actionMap).map(([key, fields]) => [key, [...fields].sort()]),
  );
}

function compareVersions(left: string, right: string): number {
  const leftParts = left.split(".").map((part) => Number(part));
  const rightParts = right.split(".").map((part) => Number(part));
  const length = Math.max(leftParts.length, rightParts.length);

  for (let index = 0; index < length; index += 1) {
    const leftPart = leftParts[index] ?? 0;
    const rightPart = rightParts[index] ?? 0;

    if (leftPart !== rightPart) {
      return leftPart - rightPart;
    }
  }

  return 0;
}

async function readOutputSchemas(sourcePath: string | undefined): Promise<CatalogOutputSchema[]> {
  if (!sourcePath) {
    return [];
  }

  const nodeFolder = path.dirname(
    path.join(process.cwd(), "node_modules", "n8n-nodes-base", sourcePath),
  );
  const schemaRoot = path.join(nodeFolder, "__schema__");

  try {
    const versionEntries = await fs.readdir(schemaRoot, { withFileTypes: true });
    const versions = versionEntries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort(compareVersions);

    const latestVersion = versions.at(-1);
    if (!latestVersion) {
      return [];
    }

    const schemaFiles = await fs.readdir(path.join(schemaRoot, latestVersion), {
      recursive: true,
      withFileTypes: true,
    });

    const summaries: CatalogOutputSchema[] = [];
    for (const entry of schemaFiles) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) {
        continue;
      }

      const relativePath = path.relative(
        path.join(schemaRoot, latestVersion),
        path.join(entry.parentPath, entry.name),
      );
      const [resource, operationFile] = relativePath.split(path.sep);
      const actionName = operationFile
        ? `${resource}.${operationFile.replace(/\.json$/i, "")}`
        : relativePath.replace(/\.json$/i, "");

      const raw = await fs.readFile(
        path.join(entry.parentPath, entry.name),
        "utf8",
      );
      const parsed = JSON.parse(raw) as {
        properties?: Record<string, unknown>;
      };
      const keys = Object.keys(parsed.properties ?? {}).slice(0, 8);

      summaries.push({
        action: actionName,
        keys,
      });
    }

    return summaries.sort((left, right) => left.action.localeCompare(right.action));
  } catch {
    return [];
  }
}

export function buildCatalogNode(
  definition: RawNodeDefinition,
  options: BuildCatalogNodeOptions = {},
): N8nCatalogNode {
  const {
    defaultPrefix = "n8n-nodes-base",
    sourcePath,
    outputSchemas = [],
    explicitType,
  } = options;
  const availableVersions = versionNumbers(definition);
  const defaultVersion =
    typeof definition.defaultVersion === "number"
      ? definition.defaultVersion
      : availableVersions.at(-1) ?? 1;
  const operationsByResource = buildOperationsByResource(definition);
  const requiredFieldsByAction = buildRequiredFieldsByAction(
    definition,
    operationsByResource,
  );
  const documentationUrls = uniqueStrings(
    (definition.codex?.resources?.primaryDocumentation ?? []).map((resource) => resource.url),
  );
  const credentialDocumentationUrls = uniqueStrings(
    (definition.codex?.resources?.credentialDocumentation ?? []).map(
      (resource) => resource.url,
    ),
  );
  const categories = uniqueStrings(definition.codex?.categories ?? []);
  const aliases = uniqueStrings(definition.codex?.alias ?? []);
  const credentials = uniqueStrings(
    (definition.credentials ?? []).map((credential) => credential.name),
  );
  const builderHints = uniqueStrings(
    (definition.builderHint?.relatedNodes ?? []).map(
      (hint) =>
        hint.nodeType && hint.relationHint
          ? `${hint.nodeType}: ${hint.relationHint}`
          : hint.relationHint || hint.nodeType,
    ),
  );
  const type =
    explicitType ||
    definition.codex?.node ||
    (definition.name.includes(".")
      ? definition.name
      : defaultPrefix
        ? `${defaultPrefix}.${definition.name}`
        : definition.name);
  const shortName = type.includes(".")
    ? (type.split(".").at(-1) ?? definition.name)
    : definition.name;
  const searchableParts = [
    definition.displayName,
    definition.name,
    type,
    definition.description,
    ...categories,
    ...aliases,
    ...credentials,
    ...Object.keys(operationsByResource),
    ...Object.values(operationsByResource).flat(),
    ...builderHints,
  ];

  return {
    type,
    shortName,
    displayName: definition.displayName || definition.name,
    description: definition.description || "",
    groups: definition.group ?? [],
    categories,
    aliases,
    credentials,
    defaultVersion,
    availableVersions,
    usableAsTool: Boolean(definition.usableAsTool),
    documentationUrls,
    credentialDocumentationUrls,
    resources: Object.keys(operationsByResource).sort(),
    operationsByResource,
    requiredFieldsByAction,
    builderHints,
    outputSchemas,
    sourcePath,
    searchText: normalizeToken(searchableParts.filter(Boolean).join(" ")),
  };
}

async function readRawCatalog(): Promise<{
  definitions: RawNodeDefinition[];
  knownNodes: KnownNodeRecord;
}> {
  const [catalogText, knownNodesText] = await Promise.all([
    fs.readFile(CATALOG_PATH, "utf8"),
    fs.readFile(KNOWN_NODES_PATH, "utf8"),
  ]);

  return {
    definitions: JSON.parse(catalogText) as RawNodeDefinition[],
    knownNodes: JSON.parse(knownNodesText) as KnownNodeRecord,
  };
}

export async function loadN8nNodeCatalog(): Promise<N8nNodeCatalog> {
  if (!catalogPromise) {
    catalogPromise = (async () => {
      const { definitions, knownNodes } = await readRawCatalog();
      const rawNodes = await Promise.all(
        definitions.map(async (definition) => {
          const sourcePath = knownNodes[definition.name]?.sourcePath;
          const outputSchemas = await readOutputSchemas(sourcePath);
          return buildCatalogNode(definition, {
            sourcePath,
            outputSchemas,
            defaultPrefix: "n8n-nodes-base",
          });
        }),
      );

      const byType = new Map<string, N8nCatalogNode>();
      for (const node of rawNodes) {
        const existing = byType.get(node.type);
        if (
          !existing ||
          node.defaultVersion > existing.defaultVersion ||
          node.outputSchemas.length > existing.outputSchemas.length
        ) {
          byType.set(node.type, node);
        }
      }

      const nodes = [...byType.values()];
      nodes.sort((left, right) => left.displayName.localeCompare(right.displayName));

      return {
        nodes,
        byType,
      };
    })();
  }

  return catalogPromise;
}

function scoreNode(node: N8nCatalogNode, terms: string[]): number {
  let score = 0;
  const haystack = node.searchText;

  for (const term of terms) {
    if (!term) {
      continue;
    }

    if (normalizeToken(node.displayName).includes(term)) {
      score += 16;
    }
    if (normalizeToken(node.shortName).includes(term)) {
      score += 14;
    }
    if (node.aliases.some((alias) => normalizeToken(alias).includes(term))) {
      score += 12;
    }
    if (node.categories.some((category) => normalizeToken(category).includes(term))) {
      score += 8;
    }
    if (haystack.includes(term)) {
      score += 2;
    }
  }

  if (node.groups.includes("trigger")) {
    score += terms.some((term) => ["trigger", "when", "every", "watch"].includes(term))
      ? 6
      : 0;
  }

  return score;
}

export function selectRelevantCatalogNodes(
  catalog: N8nNodeCatalog,
  intake: WorkflowIntake,
  clarificationAnswers?: Record<string, string>,
): N8nCatalogSelection {
  const query = [
    intake.description,
    intake.apps,
    intake.trigger,
    intake.desiredOutput,
    ...Object.values(clarificationAnswers ?? {}),
  ]
    .filter(Boolean)
    .join(" ");
  const terms = uniqueStrings(tokenize(query));

  const ranked = catalog.nodes
    .map((node) => ({
      node,
      score: scoreNode(node, terms),
    }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score)
    .map((entry) => entry.node);

  const selected = new Map<string, N8nCatalogNode>();

  for (const type of CORE_NODE_TYPES) {
    const node = catalog.byType.get(type);
    if (node) {
      selected.set(node.type, node);
    }
  }

  for (const node of ranked.slice(0, 14)) {
    selected.set(node.type, node);
  }

  return {
    totalNodes: catalog.nodes.length,
    nodes: [...selected.values()].sort((left, right) =>
      left.displayName.localeCompare(right.displayName),
    ),
  };
}

function joinMapValues(map: Record<string, string[]>, limit = 6): string {
  const parts = Object.entries(map)
    .slice(0, limit)
    .map(([resource, operations]) => `${resource}: ${operations.join(", ")}`);

  return parts.length > 0 ? parts.join("; ") : "none";
}

export function formatCatalogSelectionForPrompt(
  selection: N8nCatalogSelection,
): string {
  const lines = [
    `Official built-in n8n catalog loaded locally: ${selection.totalNodes} nodes.`,
    "Use the exact type names and versions from this grounded catalog excerpt whenever possible.",
    "Relevant built-in candidates:",
  ];

  for (const node of selection.nodes) {
    lines.push(
      `- ${node.displayName} | exact type ${node.type} | default version ${node.defaultVersion}`,
    );
    lines.push(`  description: ${node.description || "No description provided."}`);
    if (node.categories.length > 0) {
      lines.push(`  categories: ${node.categories.join(", ")}`);
    }
    if (node.aliases.length > 0) {
      lines.push(`  aliases: ${node.aliases.join(", ")}`);
    }
    if (node.credentials.length > 0) {
      lines.push(`  credentials: ${node.credentials.join(", ")}`);
    }
    lines.push(`  resources and operations: ${joinMapValues(node.operationsByResource)}`);

    const requiredActions = Object.entries(node.requiredFieldsByAction).slice(0, 4);
    if (requiredActions.length > 0) {
      lines.push(
        `  required config highlights: ${requiredActions
          .map(([action, fields]) => `${action} -> ${fields.join(", ")}`)
          .join("; ")}`,
      );
    }

    if (node.builderHints.length > 0) {
      lines.push(`  builder hints: ${node.builderHints.join(" | ")}`);
    }

    const outputHints = node.outputSchemas.slice(0, 3);
    if (outputHints.length > 0) {
      lines.push(
        `  output schema hints: ${outputHints
          .map((schema) => `${schema.action} -> ${schema.keys.join(", ") || "empty object"}`)
          .join("; ")}`,
      );
    }
  }

  return lines.join("\n");
}

function mergeIssues(issues: string[]): ValidationResult {
  return {
    valid: issues.length === 0,
    issues,
  };
}

export function validateWorkflowAgainstCatalog(
  workflow: N8nWorkflow,
  catalog: N8nNodeCatalog,
): ValidationResult {
  const issues: string[] = [];

  for (const node of workflow.nodes) {
    const catalogNode = catalog.byType.get(node.type);
    if (!catalogNode) {
      issues.push(`Node type ${node.type} is not present in the built-in n8n catalog.`);
      continue;
    }

    if (
      catalogNode.availableVersions.length > 0 &&
      !catalogNode.availableVersions.includes(node.typeVersion)
    ) {
      issues.push(
        `${node.name} uses typeVersion ${node.typeVersion}, but ${catalogNode.type} supports ${catalogNode.availableVersions.join(", ")}.`,
      );
    }

    const resource =
      typeof node.parameters.resource === "string" ? node.parameters.resource : null;
    const operation =
      typeof node.parameters.operation === "string" ? node.parameters.operation : null;

    if (resource && catalogNode.resources.length > 0 && !catalogNode.resources.includes(resource)) {
      issues.push(
        `${node.name} uses resource ${resource}, but ${catalogNode.displayName} supports ${catalogNode.resources.join(", ")}.`,
      );
    }

    if (resource && operation) {
      const validOperations = catalogNode.operationsByResource[resource] ?? [];
      if (validOperations.length > 0 && !validOperations.includes(operation)) {
        issues.push(
          `${node.name} uses ${resource}.${operation}, but ${catalogNode.displayName} supports ${validOperations.join(", ")} for ${resource}.`,
        );
      }
    }
  }

  return mergeIssues(issues);
}
