import type { Commit } from '@server/git/git.schemas.ts'
import { prNumber } from '@server/releases/release-rules.ts'
import { CopyCommitTitle } from '@/components/copy-commit-title'
import { formatDay } from '@/lib/format'

/**
 * Link to the PR on GitHub (to the commit when it has no PR number); then its title, in the parent's text size,
 * and its date.
 */
export function CommitSummary({ commit }: { commit: Commit }) {
  const pr = prNumber(commit.subject)
  const shortSha = commit.sha.slice(0, 7)
  // The subject without its trailing "(#123)", which the link already shows.
  const title = commit.subject.replace(/\s*\(#\d+\)\s*$/, '')
  return (
    <>
      <a
        href={`https://github.com/kolecto/kolecto/${pr ? `pull/${pr}` : `commit/${commit.sha}`}`}
        target="_blank"
        rel="noreferrer"
        aria-label={pr ? `PR #${pr} sur GitHub` : `Commit ${shortSha} sur GitHub`}
        className="shrink-0 rounded-md bg-muted px-1.5 text-sm font-medium text-foreground/70 hover:text-foreground hover:underline"
      >
        {pr ? `#${pr}` : shortSha}
      </a>
      {/* Two lines, not one: the title is what decides whether to tick it. */}
      <span className="line-clamp-2 min-w-0 break-words" title={commit.subject}>
        {title}
      </span>
      <span className="ml-auto shrink-0 text-sm text-muted-foreground" title={commit.date}>
        {formatDay(commit.date)}
      </span>
    </>
  )
}

export function CommitList({ commits }: { commits: Commit[] }) {
  if (commits.length === 0) return <p className="text-muted-foreground">Aucun commit.</p>
  return (
    <ul className="max-h-72 space-y-1.5 overflow-y-auto">
      {commits.map((commit) => (
        <li key={commit.sha} className="group/commit flex items-center gap-3">
          <CommitSummary commit={commit} />
          <CopyCommitTitle subject={commit.subject} />
        </li>
      ))}
    </ul>
  )
}
