import { describe, expect, it } from "vitest";

import { check_permission, get_user_role, load_auth_config } from "../auth";

const RAW_CONFIG = {
  authorization: {
    enabled: true,
    roles: {
      admin: { permissions: ["all"] },
      lead: { permissions: ["create_task", "transition_task", "create_delivery", "plan_delivery", "assign_task"] },
      contributor: { permissions: ["transition_own_task", "comment"] },
      viewer: { permissions: ["read"] },
    },
    assignments: {
      prashant: "admin",
      neha: "lead",
      arun: "contributor",
      mohan: "viewer",
    },
    policies: [
      { action: "delete_task", requires: "admin" },
      { action: "commit_delivery", requires: ["admin", "lead"] },
      { action: "override_blocked", requires: ["admin", "lead"] },
    ],
  },
};

describe("authorization model", () => {
  it("admin can do everything", () => {
    const auth = load_auth_config(RAW_CONFIG);
    expect(get_user_role("prashant", auth)).toBe("admin");
    expect(check_permission("prashant", "create_task", { config: auth })).toBe(true);
    expect(check_permission("prashant", "delete_task", { config: auth })).toBe(true);
    expect(check_permission("prashant", "commit_delivery", { config: auth })).toBe(true);
  });

  it("contributor can only transition own task", () => {
    const auth = load_auth_config(RAW_CONFIG);
    expect(get_user_role("arun", auth)).toBe("contributor");
    expect(check_permission("arun", "transition_task", { config: auth, taskOwner: "arun" })).toBe(true);
    expect(check_permission("arun", "transition_task", { config: auth, taskOwner: "other" })).toBe(false);
    expect(check_permission("arun", "create_task", { config: auth })).toBe(false);
  });

  it("viewer cannot create or transition tasks", () => {
    const auth = load_auth_config(RAW_CONFIG);
    expect(get_user_role("mohan", auth)).toBe("viewer");
    expect(check_permission("mohan", "create_task", { config: auth })).toBe(false);
    expect(check_permission("mohan", "transition_task", { config: auth, taskOwner: "mohan" })).toBe(false);
  });
});
