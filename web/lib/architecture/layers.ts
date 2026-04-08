/**
 * Maps top-level src/ directory names to architecture layers.
 *
 * Layers are still curated by hand because they're a UX choice (how the
 * grid is grouped), not derivable from the codebase. Unlike the previous
 * version, modules NOT in this map fall through to "infra" instead of
 * being silently dropped, so newly added directories show up automatically.
 */

import type { LayerKey } from "./types";

const LAYER_OVERRIDES: Record<string, LayerKey> = {
  entrypoints: "entry",

  tools: "tools",
  skills: "tools",

  commands: "commands",

  components: "ui",
  hooks: "ui",
  screens: "ui",
  keybindings: "ui",
  outputStyles: "ui",
  vim: "ui",
  ink: "ui",

  services: "services",
  plugins: "services",
  server: "services",
  bridge: "services",
  remote: "services",
  mcp: "services",

  state: "data",
  context: "data",
  memdir: "data",
  schemas: "data",

  coordinator: "core",
  tasks: "core",
  query: "core",
  assistant: "core",
  buddy: "core",

  utils: "infra",
  types: "infra",
  migrations: "infra",
  shims: "infra",
  bootstrap: "infra",
  constants: "infra",
};

/**
 * Curated one-liner descriptions used as a fallback when no docs/ section
 * matches a module name.
 */
const FALLBACK_DESCRIPTIONS: Record<string, string> = {
  entrypoints: "CLI, SDK & MCP server entry points and initialization",
  tools: "Agent tool implementations (Bash, File I/O, Search, MCP, Tasks)",
  commands: "Slash commands (/commit, /review, /config, etc.)",
  components: "Ink/React terminal UI components",
  services: "API adapters, auth, MCP, LSP, analytics, audit, plugins",
  hooks: "React hooks for permissions, keybindings, commands, settings",
  state: "React context + custom AppState store",
  utils: "Shell, file ops, permissions, config, git, model selection, telemetry",
  screens: "Full-screen UIs (Doctor, REPL, Resume, Compact)",
  skills: "Bundled skills + skill loader system",
  plugins: "Plugin marketplace & loader system",
  coordinator: "Multi-agent coordination & supervisor logic",
  tasks: "Task management (shell tasks, agent tasks, teammates)",
  context: "React context providers (notifications, stats, FPS)",
  memdir: "Persistent memory system (CLAUDE.md, user/project memory)",
  keybindings: "Vim mode & keybinding configuration",
  types: "TypeScript type definitions",
  migrations: "Config migrations between versions",
  query: "Query pipeline & processing",
  server: "Server/daemon mode with database layer",
  bridge: "Bidirectional IDE communication layer (VS Code, JetBrains)",
  outputStyles: "Output formatting & theming",
  remote: "Remote session handling",
};

export function layerForModule(name: string): LayerKey {
  return LAYER_OVERRIDES[name] ?? "infra";
}

export function fallbackDescription(name: string): string {
  return FALLBACK_DESCRIPTIONS[name] ?? `Top-level src/${name}/ module`;
}
