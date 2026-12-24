/** Búsqueda en los repos bajados (v2): lo comparten main y la interfaz. */
export interface LocalRepo { name: string; path: string; usedAt: number }
export interface RepoQuery { query: string; matchCase?: boolean; wholeWord?: boolean; useRegex?: boolean; /** `*.cs, sql` */ files?: string }
export interface RepoHit { path: string; line: number; text: string }
export interface RepoFound { id: number; repo: LocalRepo; hits: RepoHit[]; limited: boolean; error: string | null }
export interface RepoSummary { repos: number; hits: number; limited: boolean; failed: { repo: string; error: string }[]; stopped: boolean }
