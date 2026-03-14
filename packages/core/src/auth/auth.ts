export type Role = "admin" | "lead" | "contributor" | "viewer";

export type Permission =
  | "all"
  | "read"
  | "comment"
  | "create_task"
  | "transition_task"
  | "transition_own_task"
  | "create_delivery"
  | "plan_delivery"
  | "assign_task"
  | "delete_task"
  | "commit_delivery"
  | "override_blocked";

export type PolicyAction = "delete_task" | "commit_delivery" | "override_blocked" | "transition_task" | "create_delivery";

export type AuthPolicy = {
  action: PolicyAction;
  requires: Role[];
};

export type AuthConfig = {
  enabled: boolean;
  roles: Record<Role, { permissions: Permission[] }>;
  assignments: Record<string, Role>;
  policies: AuthPolicy[];
};

export type PermissionContext = {
  config: AuthConfig;
  taskOwner?: string | null;
};

const DEFAULT_AUTH_CONFIG: AuthConfig = {
  enabled: false,
  roles: {
    admin: { permissions: ["all"] },
    lead: {
      permissions: ["create_task", "transition_task", "create_delivery", "plan_delivery", "assign_task"],
    },
    contributor: { permissions: ["transition_own_task", "comment"] },
    viewer: { permissions: ["read"] },
  },
  assignments: {},
  policies: [
    { action: "delete_task", requires: ["admin"] },
    { action: "commit_delivery", requires: ["admin", "lead"] },
    { action: "override_blocked", requires: ["admin", "lead"] },
  ],
};

function normalizeRole(value: unknown): Role | null {
  if (typeof value !== "string") return null;
  if (value === "admin" || value === "lead" || value === "contributor" || value === "viewer") return value;
  return null;
}

function asPermissions(value: unknown): Permission[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => String(entry))
    .filter((entry): entry is Permission => {
      return (
        entry === "all" ||
        entry === "read" ||
        entry === "comment" ||
        entry === "create_task" ||
        entry === "transition_task" ||
        entry === "transition_own_task" ||
        entry === "create_delivery" ||
        entry === "plan_delivery" ||
        entry === "assign_task" ||
        entry === "delete_task" ||
        entry === "commit_delivery" ||
        entry === "override_blocked"
      );
    });
}

function normalizeUser(value: string): string {
  return value.trim().toLowerCase();
}

function loadPolicies(raw: unknown): AuthPolicy[] {
  if (!Array.isArray(raw)) return [...DEFAULT_AUTH_CONFIG.policies];
  const out: AuthPolicy[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const action = typeof record.action === "string" ? record.action : "";
    if (
      action !== "delete_task" &&
      action !== "commit_delivery" &&
      action !== "override_blocked" &&
      action !== "transition_task" &&
      action !== "create_delivery"
    ) {
      continue;
    }
    const requiresRaw = record.requires;
    const requiresList = Array.isArray(requiresRaw) ? requiresRaw : [requiresRaw];
    const requires = requiresList
      .map((role) => normalizeRole(role))
      .filter((role): role is Role => Boolean(role));
    if (requires.length === 0) continue;
    out.push({ action, requires });
  }
  return out.length > 0 ? out : [...DEFAULT_AUTH_CONFIG.policies];
}

/**
 * Loads authorization policy from config.yml-compatible object.
 * [SPEC: Architecture v2.0 §20]
 */
export function load_auth_config(config: unknown): AuthConfig {
  const source = config && typeof config === "object" ? (config as Record<string, unknown>) : {};
  const rawAuth =
    source.authorization && typeof source.authorization === "object"
      ? (source.authorization as Record<string, unknown>)
      : {};

  const enabled = Boolean(rawAuth.enabled ?? false);
  const rawRoles = rawAuth.roles && typeof rawAuth.roles === "object" ? (rawAuth.roles as Record<string, unknown>) : {};
  const roles: AuthConfig["roles"] = {
    admin: { permissions: [...DEFAULT_AUTH_CONFIG.roles.admin.permissions] },
    lead: { permissions: [...DEFAULT_AUTH_CONFIG.roles.lead.permissions] },
    contributor: { permissions: [...DEFAULT_AUTH_CONFIG.roles.contributor.permissions] },
    viewer: { permissions: [...DEFAULT_AUTH_CONFIG.roles.viewer.permissions] },
  };
  for (const role of Object.keys(roles) as Role[]) {
    const roleConfig = rawRoles[role];
    if (!roleConfig || typeof roleConfig !== "object") continue;
    const permissions = asPermissions((roleConfig as Record<string, unknown>).permissions);
    if (permissions.length > 0) {
      roles[role].permissions = permissions;
    }
  }

  const rawAssignments =
    rawAuth.assignments && typeof rawAuth.assignments === "object"
      ? (rawAuth.assignments as Record<string, unknown>)
      : {};
  const assignments: Record<string, Role> = {};
  for (const [user, roleRaw] of Object.entries(rawAssignments)) {
    const role = normalizeRole(roleRaw);
    if (!role) continue;
    assignments[normalizeUser(user)] = role;
  }

  const policies = loadPolicies(rawAuth.policies);
  return {
    enabled,
    roles,
    assignments,
    policies,
  };
}

/**
 * Returns mapped role for a user, defaulting to viewer.
 * [SPEC: Architecture v2.0 §20]
 */
export function get_user_role(user: string, config: AuthConfig): Role {
  const key = normalizeUser(user);
  return config.assignments[key] ?? "viewer";
}

function hasRolePolicyOverride(role: Role, action: Permission, config: AuthConfig): boolean {
  const policy = config.policies.find((entry) => entry.action === action);
  if (!policy) return true;
  return policy.requires.includes(role);
}

/**
 * Checks whether user is allowed to perform a given action in context.
 * [SPEC: Architecture v2.0 §20]
 */
export function check_permission(user: string, action: Permission, context: PermissionContext): boolean {
  const { config } = context;
  if (!config.enabled) return true;

  const role = get_user_role(user, config);
  const rolePermissions = new Set(config.roles[role]?.permissions ?? []);

  let allowed = rolePermissions.has("all") || rolePermissions.has(action);
  if (!allowed && action === "transition_task" && rolePermissions.has("transition_own_task")) {
    const owner = context.taskOwner?.trim() ?? "";
    allowed = owner.length > 0 && normalizeUser(owner) === normalizeUser(user);
  }
  if (!allowed) return false;
  return hasRolePolicyOverride(role, action, config);
}
