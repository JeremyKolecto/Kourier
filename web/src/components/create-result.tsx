import { prNumber } from '@server/releases/release-rules.ts'
import type { CreateReleaseOutcome } from '@server/releases/releases.schemas.ts'
import { CircleX } from 'lucide-react'
import { CommitSummary } from '@/components/commits'
import { CopyCommitTitle } from '@/components/copy-commit-title'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

interface BlockedReleaseProps {
  outcome: Extract<CreateReleaseOutcome, { ok: false }>
  /** The ticked commits: a suggestion already among them shows as added. */
  selected: ReadonlySet<string>
  /** Adds a suggested commit to the selection. */
  onAdd: (sha: string) => void
  /** Adds the suggested commits to the blocked request and runs it again. */
  onRetryWith: (shas: string[]) => void
}

/** The commit that didn't apply (nothing was pushed), the way out first, then the files and git's message. */
export function BlockedRelease({ outcome, selected, onAdd, onRetryWith }: BlockedReleaseProps) {
  const pr = prNumber(outcome.blocking.subject)
  return (
    <Alert className="border-red-200 bg-red-50 text-red-900">
      <CircleX />
      <AlertTitle className="text-base">
        Conflit sur {pr ? `#${pr}` : outcome.blocking.sha.slice(0, 7)} : rien n'a été poussé
      </AlertTitle>
      <AlertDescription className="space-y-3 text-foreground [&_a]:no-underline">
        <div className="group/commit flex items-center gap-3">
          <CommitSummary commit={outcome.blocking} />
          <CopyCommitTitle subject={outcome.blocking.subject} />
        </div>
        {outcome.suggestions.length === 0 ? (
          <p className="text-muted-foreground">Aucun prérequis trouvé parmi les commits à livrer.</p>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">Probablement nécessaire avant :</p>
              <Button onClick={() => onRetryWith(outcome.suggestions.map((commit) => commit.sha))}>
                Ajouter et réessayer
              </Button>
            </div>
            <ul className="space-y-1.5">
              {outcome.suggestions.map((commit) => (
                <li key={commit.sha} className="group/commit flex items-center gap-3">
                  <CommitSummary commit={commit} />
                  <CopyCommitTitle subject={commit.subject} />
                  <Button variant="outline" disabled={selected.has(commit.sha)} onClick={() => onAdd(commit.sha)}>
                    {selected.has(commit.sha) ? 'Ajouté' : 'Ajouter'}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {outcome.files.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-muted-foreground">En conflit :</span>
            {outcome.files.map((file) => (
              <code key={file} className="rounded border bg-background/70 px-1.5 py-0.5 text-sm wrap-anywhere">
                {file}
              </code>
            ))}
          </div>
        )}
        <details>
          <summary className="cursor-pointer text-muted-foreground">Message de git</summary>
          <pre className="mt-2 max-h-40 overflow-auto rounded border bg-background/70 p-2 text-sm whitespace-pre-wrap">
            {outcome.message}
          </pre>
        </details>
      </AlertDescription>
    </Alert>
  )
}
