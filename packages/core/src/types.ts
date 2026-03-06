export const ITEM_TYPES = ["epic", "story", "task", "bug", "spike"] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export const ITEM_STATUSES = ["todo", "in_progress", "blocked", "done"] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export interface ItemLinks {
  github_issue?: string;
  github_pr?: string;
}

export interface AgentSpec {
  goal?: string;
  context_paths?: string[];
  commands?: {
    build?: string;
    test?: string;
    lint?: string;
    [key: string]: string | undefined;
  };
  constraints?: string[];
  risks?: string[];
  prompt_hints?: string[];
}

export interface BacklogItemData {
  id: string;
  type: ItemType;
  title: string;
  status: ItemStatus;
  created: string;
  updated: string;
  priority?: string;
  points?: number;
  owner?: string;
  labels?: string[];
  links?: ItemLinks;
  depends_on?: string[];
  acceptance?: string[];
  agent?: AgentSpec;
  parent_id?: string;
}

export interface BacklogItem extends BacklogItemData {
  body: string;
  filePath: string;
}

export interface RepoConfig {
  spec_version: number;
  id_prefix: string;
  id_strategy?: "text" | "counter";
  next_id?: number;
}

export interface RepoState {
  rootDir: string;
  workspaceDir: ".coop";
  config: RepoConfig;
  items: BacklogItem[];
  itemsById: Map<string, BacklogItem>;
}

export interface CreateItemParams {
  id?: string;
  type: ItemType;
  title: string;
  status?: ItemStatus;
  priority?: string;
  points?: number;
  owner?: string;
  labels?: string[];
  links?: ItemLinks;
  depends_on?: string[];
  acceptance?: string[];
  agent?: AgentSpec;
  parent_id?: string;
  body?: string;
}

export interface UpdateItemParams {
  title?: string;
  status?: ItemStatus;
  type?: ItemType;
  priority?: string;
  points?: number;
  owner?: string;
  labels?: string[];
  links?: ItemLinks;
  depends_on?: string[];
  acceptance?: string[];
  agent?: AgentSpec;
  body?: string;
}

export interface FilterSpec {
  status?: string;
  owner?: string;
  label?: string;
  type?: ItemType | ItemType[] | string;
  search?: string;
}
