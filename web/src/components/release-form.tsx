import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { pickedFrom } from '@server/releases/release-rules.ts'
import { bumpSchema, versionOf } from '@server/releases/releases.schemas.ts'
import type { Bump } from '@server/releases/releases.schemas.ts'
import { useState } from 'react'
import { CommitSummary } from '@/components/commits'
import { CopyCommitTitle } from '@/components/copy-commit-title'
import { BlockedRelease } from '@/components/create-result'
import { ErrorAlert } from '@/components/error-alert'
import { countCommits } from '@/lib/format'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { orpc } from '@/lib/orpc'

interface ReleaseFormProps {
  /** Called with the pushed branch, which becomes the new release to deploy. */
  onCreated: (branch: string) => void
}

/** Main's pending commits for prod's release; the selected ones are cherry-picked into the next release branch. */
export function ReleaseForm({ onCreated }: ReleaseFormProps) {
  const queryClient = useQueryClient()
  const state = useQuery(orpc.state.queryOptions())
  const [bump, setBump] = useState<Bump>('patch')
  // Kept across a refresh or a base change; only the listed commits count.
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())

  // A release starts from prod's; from the highest one while prod's is unknown.
  const prod = state.data?.prod.deployed?.headBranch
  const base = prod ?? state.data?.releases[0]
  const pending = useQuery(orpc.pending.queryOptions({ input: base ? { base } : skipToken }))
  const commits = pending.data?.toReversed() ?? [] // newest first
  // The content says why: the list's error, or the state's at the top of the page.
  const unavailable = pending.isError || (!base && state.isError)
  const nextVersions = state.data?.nextVersions
  const shas = commits.filter((commit) => selected.has(commit.sha)).map((commit) => commit.sha)

  const create = useMutation(
    orpc.createRelease.mutationOptions({
      onSuccess: (outcome) => {
        if (!outcome.ok) return
        setSelected(new Set())
        onCreated(outcome.branch)
        void queryClient.invalidateQueries({ queryKey: orpc.state.key() })
      },
    }),
  )

  // The release just created: its commits stay listed (prod hasn't changed), marked as already in it.
  const created = create.data?.ok === true && create.variables ? { ...create.variables, branch: create.data.branch } : null
  const createdDiff = useQuery(
    orpc.diff.queryOptions({ input: created ? { base: created.base, head: created.branch } : skipToken }),
  )
  const inCreated = new Set(createdDiff.data?.commits.flatMap(pickedFrom))

  function select(sha: string, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current)
      if (checked) next.add(sha)
      else next.delete(sha)
      return next
    })
  }

  function addToSelection(shas: string[]) {
    setSelected((current) => new Set([...current, ...shas]))
  }

  /** Runs the blocked request again with the suggested commits, and ticks them. */
  function retryWith(shas: string[]) {
    const blocked = create.variables
    if (!blocked) return
    addToSelection(shas)
    create.mutate({ ...blocked, shas: [...blocked.shas, ...shas] })
  }

  function createLabel(): string {
    if (create.isPending) return 'Création en cours…'
    if (shas.length === 0) return 'Sélectionnez des commits'
    const version = nextVersions?.[bump] ?? 'la branche'
    return `Créer ${version} · ${countCommits(shas.length)}`
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg font-semibold">
          À livrer {!unavailable && <Badge variant="secondary">{pending.data?.length ?? '…'}</Badge>}
        </CardTitle>
        {base ? (
          <CardDescription>
            Nouvelle release = {versionOf(base)}
            {base === prod ? ' (prod)' : ''} + les commits cochés
          </CardDescription>
        ) : (
          // Nothing when the state failed: the card's content says so.
          state.isPending && <Skeleton className="h-5 w-64" />
        )}
      </CardHeader>

      <CardContent className="text-sm">
        {pending.isError ? (
          <ErrorAlert error={pending.error} />
        ) : !base && state.isError ? (
          // No base to list from: the state's error shows at the top of the page.
          <p className="text-muted-foreground">Indisponible : voir l'erreur en haut de la page.</p>
        ) : !pending.data ? (
          <div className="space-y-2">
            {[1, 2, 3, 4].map((row) => (
              <Skeleton key={row} className="h-6" />
            ))}
          </div>
        ) : commits.length === 0 ? (
          <Empty className="p-4">
            <EmptyHeader>
              <EmptyTitle>Rien à livrer</EmptyTitle>
              <EmptyDescription>{base ? versionOf(base) : 'La base'} contient déjà tous les commits purchase de main.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="space-y-1">
            {commits.map((commit) => (
              // The copy button sits outside the label: a click on it must not tick the commit.
              <li key={commit.sha} className="group/commit flex items-center gap-1">
                <label className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-1 py-1 hover:bg-muted/50">
                  <Checkbox
                    checked={selected.has(commit.sha)}
                    disabled={create.isPending}
                    onCheckedChange={(checked) => select(commit.sha, checked)}
                  />
                  <CommitSummary commit={commit} />
                </label>
                {created && inCreated.has(commit.sha) && (
                  <Badge variant="secondary">dans {versionOf(created.branch)}</Badge>
                )}
                <CopyCommitTitle subject={commit.subject} />
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <CardFooter className="flex-col items-stretch gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ToggleGroup
            variant="outline"
            aria-label="Niveau de version"
            value={[bump]}
            onValueChange={([value]) => {
              // Clicking the chosen bump again empties the group: keep it.
              const next = bumpSchema.options.find((option) => option === value)
              if (next) setBump(next)
            }}
          >
            {bumpSchema.options.map((option) => (
              <ToggleGroupItem
                key={option}
                value={option}
                // The chosen one in the primary color: the toggle's own pressed gray is the same as its hover.
                className="h-auto gap-2 px-3 py-1.5 aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary/90 aria-pressed:hover:text-primary-foreground"
              >
                {option}
                {(nextVersions || state.isPending) && (
                  <span className="text-muted-foreground group-aria-pressed/toggle:text-primary-foreground/70">
                    {nextVersions?.[option] ?? '…'}
                  </span>
                )}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Button
            disabled={!base || shas.length === 0 || create.isPending}
            onClick={() => base && create.mutate({ base, bump, shas })}
          >
            {create.isPending && <Spinner aria-hidden />}
            {createLabel()}
          </Button>
        </div>
        {create.isPending && <p className="text-sm text-muted-foreground">Cherry-pick en cours dans un worktree temporaire…</p>}
        {create.isError && <ErrorAlert error={create.error} />}
        {create.data?.ok === false && (
          <BlockedRelease
            outcome={create.data}
            selected={selected}
            onAdd={(sha) => addToSelection([sha])}
            onRetryWith={retryWith}
          />
        )}
      </CardFooter>
    </Card>
  )
}
