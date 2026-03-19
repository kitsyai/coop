export interface AgentContractPermissions {
  read_paths: string[];
  write_paths: string[];
  allowed_commands: string[];
  forbidden_commands: string[];
}

export interface AgentContractConstraints {
  max_tokens: number;
  max_duration_minutes: number;
  max_file_changes: number;
  require_tests: boolean;
}

export interface AgentContractRelatedArtifacts {
  task_id: string;
  artifacts: Array<{
    type: string;
    target?: string;
    path?: string;
  }>;
}

export interface AgentContractContext {
  paths: string[];
  files: string[];
  tasks: string[];
  acceptance_criteria: string[];
  tests_required: string[];
  authority_refs: string[];
  derived_refs: string[];
  related_task_artifacts: AgentContractRelatedArtifacts[];
}

export interface AgentContract {
  task_id: string;
  goal: string;
  executor: string;
  permissions: AgentContractPermissions;
  constraints: AgentContractConstraints;
  context: AgentContractContext;
  output_requirements: string[];
}
