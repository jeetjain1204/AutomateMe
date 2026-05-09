export type WorkflowIntake = {
  description: string;
  apps?: string;
  trigger?: string;
  desiredOutput?: string;
};

export type ClarificationQuestion = {
  id: string;
  question: string;
  reason: string;
  placeholder?: string;
};

export type BlueprintNode = {
  name: string;
  type: string;
  purpose: string;
  setup?: string;
};

export type CredentialPlaceholder = {
  service: string;
  label: string;
  reason: string;
};

export type WorkflowWarning = {
  level: "info" | "warning" | "danger";
  message: string;
};

export type AutomationBlueprint = {
  summary: string;
  assumptions: string[];
  questions: string[];
  nodes: BlueprintNode[];
  credentials: CredentialPlaceholder[];
  warnings: WorkflowWarning[];
};

export type N8nConnectionTarget = {
  node: string;
  type: "main" | string;
  index: number;
};

export type N8nNode = {
  id?: string;
  name: string;
  type: string;
  typeVersion: number;
  position: [number, number];
  parameters: Record<string, unknown>;
  credentials?: Record<string, unknown>;
};

export type N8nWorkflow = {
  name: string;
  active?: boolean;
  nodes: N8nNode[];
  connections: Record<string, { main?: N8nConnectionTarget[][] }>;
  settings?: Record<string, unknown>;
};

export type ValidationResult = {
  valid: boolean;
  issues: string[];
};

export type WorkflowPackage = AutomationBlueprint & {
  workflowJson: N8nWorkflow;
  validation: ValidationResult;
};

export type GeneratedWorkflowPackage = AutomationBlueprint & {
  workflowJson: N8nWorkflow;
};

export type WorkflowClarification = {
  status: "needs_clarification";
  intakeSummary: string;
  questions: ClarificationQuestion[];
};

export type WorkflowReady = {
  status: "ready";
  workflow: WorkflowPackage;
};

export type WorkflowGenerationResponse = WorkflowClarification | WorkflowReady;
