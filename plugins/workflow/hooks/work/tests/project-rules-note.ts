export const HEADER = 'Project rules, appended by the /work mod:'

export function conventions(files: string): string {
  return `Un-numbered conventions: read ${files} in the worktree and treat each rule in their prose as \`[review]\`, labelled by file and topic (\`AGENTS.md: typed errors\`).`
}

export function unreadLine(what: string): string {
  return `Could not read the project rules: ${what}. Read the worktree's \`AGENTS.md\` and \`CLAUDE.md\` files yourself for your \`P#\` rules; do not conclude the project has none.`
}
