# COOP v1 to v2 Migration

COOP v2 changes the on-disk layout from a flat project structure under `.coop/` to a workspace + project layout under `.coop/projects/<project.id>/`.

## What Changed

v1 layout:

```text
.coop/
  config.yml
  tasks/
  ideas/
  tracks/
  deliveries/
  resources/
  templates/
  plugins/
  hooks/
  runs/
  decisions/
  history/
  .index/
```

v2 layout:

```text
.coop/
  config.yml
  projects/
    <project.id>/
      config.yml
      tasks/
      ideas/
      tracks/
      deliveries/
      resources/
      templates/
      plugins/
      hooks/
      runs/
      decisions/
      history/
      .index/
```

In v2:
- `.coop/config.yml` is workspace config
- `.coop/projects/<project.id>/config.yml` is project config
- the workspace can host multiple COOP projects
- commands auto-select the only project in a single-project workspace

## Migration Command

Run this from the repository root:

```bash
coop migrate workspace-layout --to v2
coop index rebuild
```

## What The Migration Does

1. detects a legacy flat `.coop/` project
2. reads the current `project.id`
3. creates `.coop/projects/<project.id>/`
4. moves project-scoped directories and files into that project root
5. writes workspace `.coop/config.yml` with `current_project`
6. rebuilds the project index

## Dry Run

Use dry-run first if you want to inspect the move plan:

```bash
coop migrate workspace-layout --to v2 --dry-run
```

## After Migration

Validate the workspace:

```bash
coop project list
coop project show
coop index rebuild
coop graph next
coop plan delivery MVP
coop ui
```

If the workspace later contains more than one project:

```bash
coop project use <id>
# or
coop --project <id> list tasks
```

## `heypkv-webapp` Example

```bash
pnpm add -D @kitsy/coop@2.1.0
pnpm exec coop migrate workspace-layout --to v2
pnpm exec coop index rebuild
pnpm exec coop graph next --delivery MVP
pnpm exec coop plan delivery MVP
pnpm exec coop ui
```

## Notes

- v2 still detects the legacy layout long enough to support migration.
- New writes should target the v2 layout only.
- Keep `.coop/.ignore` and `.coop/.gitignore` committed so logs and temp files stay out of source control.
