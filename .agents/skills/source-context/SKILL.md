---
name: source-context
description: Fetch a dependency's source code to read its real implementation and tests. Use when docs or types don't explain a library's behavior, when debugging library internals, or when a claim needs evidence from the source.
---

# Source Context

Fetches dependency source code so agents can read implementations, not just types. Clones repositories at the correct version tag and caches them globally at `~/.opensrc/`.

Read the source yourself when a handful of searches and file reads will answer the question. Use a subagent only for a large, independent investigation, such as tracing behavior across much of a library, where the raw source would crowd out the main thread.

Give the subagent the full target and question, including any version or cwd constraints. Have it resolve the source tree with `opensrc path ...` and return only the relevant files, symbols, and conclusions.

## Usage Examples

```bash
rg "parse" $(opensrc path zod)
cat $(opensrc path zod)/src/types.ts
find $(opensrc path zod) -name "*.test.ts"
grep "parse" $(opensrc path zod)/src/types.ts

# Specific versions
## opensrc path zod@3.22.0
opensrc path pypi:flask@3.0.0
```

`opensrc path <pkg>` prints the absolute path to downloaded source. Always prefer providing a version of the package to avoid unexpected behavior.

### Version Resolution

For npm packages, `opensrc` can resolve the installed version from lockfiles such as `package-lock.json`, `bun.lock`, `pnpm-lock.yaml`, and `yarn.lock`. Use `--cwd` when the lockfiles are elsewhere in the project:

```bash
opensrc path zod --cwd /path/to/project/lock-file
```

## When to Use This Skill

Use it when you need to:

- Understand behavior that docs or types do not explain
- Debug unexpected library behavior
- Verify how a dependency handles edge cases
- Learn from a real implementation instead of an API summary
- Support a recommendation or fix with source-backed evidence

## When Not to Use It

Do not fetch source for:

- Simple API usage questions
- Setup or installation questions
- Cases where docs or types already answer the question
- Broad research that does not require implementation details
