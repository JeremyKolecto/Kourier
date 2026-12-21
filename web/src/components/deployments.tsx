import { skipToken, useQuery } from '@tanstack/react-query'
import type { DeployEnv, DeployRun } from '@server/deployments/deployments.schemas.ts'
import { versionOf } from '@server/releases/releases.schemas.ts'
import { Ban, CircleCheck, CircleX, TriangleAlert } from 'lucide-react'
import { useRef, useState } from 'react'
import type { RefObject } from 'react'
import { CommitList } from '@/components/commits'
import { ErrorAlert } from '@/components/error-alert'
import { ExternalLink } from '@/components/external-link'
import { ReleaseTicketsPreview } from '@/components/jira-tickets'
import { VersionSelect } from '@/components/version-select'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { countCommits, formatDayTime } from '@/lib/format'
import { orpc } from '@/lib/orpc'
import { useDeployStarts, WATCH_NEW_RUN_MS } from '@/lib/use-deploy'
import type { Deploy } from '@/lib/use-deploy'

const POLL_MS = 10_000

interface DeployDialogProps {
  env: DeployEnv
  /** The release to deploy; without one, the dialog picks it first ("Autre version…"). */
  branch?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The card's deploy: the card shows that it started once the dialog closes. */
  deploy: Deploy
}

/** Deploys a release to `env`: prod through ProdDeployForm's guards. Closes once started, stays open on an error. */
export function DeployDialog({ env, branch, open, onOpenChange, deploy }: DeployDialogProps) {
  const confirmInputRef = useRef<HTMLInputElement>(null)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* A given prod release starts on the version to retype; otherwise focus goes to the first field, the picker. */}
      <DialogContent className="sm:max-w-xl" initialFocus={branch && env === 'prod' ? confirmInputRef : undefined}>
        {/* Mounted on each opening: the picked and retyped versions start empty. */}
        <DeployDialogBody
          env={env}
          givenBranch={branch}
          deploy={deploy}
          confirmInputRef={confirmInputRef}
          onStarted={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}

interface DeployDialogBodyProps {
  env: DeployEnv
  givenBranch: string | undefined
  deploy: Deploy
  confirmInputRef: RefObject<HTMLInputElement | null>
  onStarted: () => void
}

function DeployDialogBody({ env, givenBranch, deploy, confirmInputRef, onStarted }: DeployDialogBodyProps) {
  const state = useQuery(orpc.state.queryOptions())
  const [picked, setPicked] = useState<string>()
  const branch = givenBranch ?? picked
  const prod = state.data?.prod.deployed?.headBranch ?? null
  const staging = state.data?.staging.deployed?.headBranch ?? null
  const current = env === 'prod' ? prod : staging

  function start(confirm?: string) {
    if (branch) deploy.mutate({ branch, env, confirm }, { onSuccess: onStarted })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {givenBranch ? `Déployer ${versionOf(givenBranch)} en ${env}` : `Déployer une autre version en ${env}`}
        </DialogTitle>
        <DialogDescription>
          {env === 'prod' ? 'Prod' : 'Staging'} : {current ? versionOf(current) : 'inconnue'} →{' '}
          {branch ? versionOf(branch) : '…'}
        </DialogDescription>
      </DialogHeader>
      {!givenBranch && <VersionSelect label="Version" value={picked} onChange={setPicked} />}
      {env === 'prod' ? (
        branch ? (
          // A new pick starts a new form: the retyped version empties.
          <ProdDeployForm
            key={branch}
            branch={branch}
            prod={prod}
            staging={staging}
            inputRef={confirmInputRef}
            deploying={deploy.isPending}
            error={deploy.error}
            onConfirm={start}
          />
        ) : (
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Annuler</DialogClose>
            <Button variant="destructive" disabled>
              Déployer en prod
            </Button>
          </DialogFooter>
        )
      ) : (
        <>
          {deploy.error && <ErrorAlert error={deploy.error} />}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Annuler</DialogClose>
            <Button disabled={!branch || deploy.isPending} onClick={() => start()}>
              {deploy.isPending && <Spinner aria-hidden />}
              {branch ? `Déployer ${versionOf(branch)} en staging` : 'Déployer en staging'}
            </Button>
          </DialogFooter>
        </>
      )}
    </>
  )
}

/** The latest deploy runs. Polls the state while one is going, and just after a deploy starts. */
export function RecentRuns() {
  // The newest start's run may not be on GitHub yet: keep polling until it shows up.
  const watchNewRunUntil = Math.max(0, ...useDeployStarts().map((start) => start.at)) + WATCH_NEW_RUN_MS
  const state = useQuery(
    orpc.state.queryOptions({
      // While a deploy runs, reload every 10 s: its run below, then prod/staging once it succeeds.
      refetchInterval: (query) => {
        const running = query.state.data?.runs.some((run) => run.status !== 'completed')
        return running || Date.now() < watchNewRunUntil ? POLL_MS : false
      },
    }),
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg font-semibold">Derniers déploiements</CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        {state.isError && !state.data ? (
          <p className="text-muted-foreground">Indisponible : voir l'erreur en haut de la page.</p>
        ) : !state.data ? (
          <div className="space-y-2">
            {[1, 2, 3].map((row) => (
              <Skeleton key={row} className="h-6" />
            ))}
          </div>
        ) : state.data.runs.length === 0 ? (
          <Empty className="p-4">
            <EmptyHeader>
              <EmptyTitle>Aucun déploiement récent</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <Table>
            <TableHeader className="sr-only">
              <TableRow>
                <TableHead>Statut</TableHead>
                <TableHead>Environnement</TableHead>
                <TableHead>Version</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Lien</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.data.runs.map((run) => (
                <RunRow key={run.databaseId} run={run} />
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}

interface ProdDeployFormProps {
  branch: string
  /** The branches on prod and staging; null when no successful deploy was found. */
  prod: string | null
  staging: string | null
  /** The retyped version's field, focused when the dialog opens. */
  inputRef: RefObject<HTMLInputElement | null>
  deploying: boolean
  error: Error | null
  onConfirm: (confirm: string) => void
}

/** What changes on prod, a warning before an unusual deploy, and the version to retype. The dialog holds the title. */
function ProdDeployForm({ branch, prod, staging, inputRef, deploying, error, onConfirm }: ProdDeployFormProps) {
  const version = versionOf(branch)
  const [typed, setTyped] = useState('')
  const alreadyOnProd = branch === prod
  const compare = prod && !alreadyOnProd ? prod : null
  const added = useQuery(orpc.diff.queryOptions({ input: compare ? { base: compare, head: branch } : skipToken }))
  // A rollback, or a branch cut beside prod: what prod has and the branch lacks goes away.
  const removed = useQuery(orpc.diff.queryOptions({ input: compare ? { base: branch, head: compare } : skipToken }))
  const canDeploy = !alreadyOnProd && typed.trim() === version && !deploying

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (canDeploy) onConfirm(typed.trim())
      }}
    >
      <div className="space-y-4 text-sm">
        {alreadyOnProd ? (
          <p className="font-medium">{version} tourne déjà en prod.</p>
        ) : (
          <>
            {branch !== staging && (
              <Alert>
                <TriangleAlert />
                <AlertTitle>
                  {version} n'est pas la version en staging ({staging ? versionOf(staging) : 'inconnue'})
                </AlertTitle>
              </Alert>
            )}
            {added.data && removed.data && removed.data.commits.length > 0 && (
              <Alert className="border-red-200 bg-red-50 text-red-900">
                <TriangleAlert />
                <AlertTitle>
                  Retour arrière : {countCommits(removed.data.commits.length)} de la prod absent
                  {removed.data.commits.length > 1 ? 's' : ''} de {version}
                </AlertTitle>
                <AlertDescription className="text-foreground [&_a]:no-underline">
                  <CommitList commits={removed.data.commits} />
                </AlertDescription>
              </Alert>
            )}
            {!compare ? (
              <p className="font-medium">Version en prod inconnue : impossible d'afficher les changements.</p>
            ) : added.isError ? (
              <ErrorAlert error={added.error} />
            ) : removed.isError ? (
              <ErrorAlert error={removed.error} />
            ) : !added.data || !removed.data ? (
              <Skeleton className="h-24 w-full" />
            ) : added.data.commits.length === 0 ? (
              <p className="font-medium">Aucun commit ajouté.</p>
            ) : (
              <div className="space-y-2">
                <p>
                  <strong>
                    {countCommits(added.data.commits.length)} ajouté{added.data.commits.length > 1 ? 's' : ''}
                  </strong>{' '}
                  · <ExternalLink href={added.data.compareUrl}>Comparer</ExternalLink>
                </p>
                <CommitList commits={added.data.commits} />
                <ReleaseTicketsPreview base={compare} head={branch} />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="prod-version">
                Pour confirmer, retapez la version <strong>{version}</strong>
              </Label>
              <Input
                id="prod-version"
                ref={inputRef}
                autoComplete="off"
                spellCheck={false}
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
              />
            </div>
          </>
        )}
        {error && <ErrorAlert error={error} />}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Annuler</DialogClose>
        <Button type="submit" variant="destructive" disabled={!canDeploy}>
          {deploying && <Spinner aria-hidden />}
          {deploying ? 'Déploiement…' : 'Déployer en prod'}
        </Button>
      </DialogFooter>
    </form>
  )
}

const RUN_LABELS: Record<string, string> = {
  failure: 'Échec',
  in_progress: 'En cours',
  queued: 'En attente',
  waiting: 'En attente',
}

function RunRow({ run }: { run: DeployRun }) {
  const { env } = run
  const version = versionOf(run.headBranch)
  return (
    <TableRow>
      <TableCell>
        <RunStatus run={run} />
      </TableCell>
      <TableCell>
        <Badge variant="outline">{env}</Badge>
      </TableCell>
      {/* max-w-0 + w-full: this column takes the rest of the width and truncates long branch names. */}
      <TableCell className="w-full max-w-0 truncate font-medium" title={run.headBranch}>
        {version}
      </TableCell>
      <TableCell className="text-muted-foreground">{formatDayTime(run.createdAt)}</TableCell>
      <TableCell className="text-right">
        <ExternalLink href={run.url} label={`Run ${version} en ${env} sur GitHub`}>
          Voir
        </ExternalLink>
      </TableCell>
    </TableRow>
  )
}

/** Success is the usual case: an icon only (named for screen readers). Anything else is spelled out. */
export function RunStatus({ run }: { run: DeployRun }) {
  if (run.status !== 'completed') {
    return (
      <span className="flex items-center gap-1.5 text-sky-700">
        <Spinner aria-hidden />
        {RUN_LABELS[run.status] ?? run.status}
      </span>
    )
  }
  if (run.conclusion === 'success') {
    return (
      <span className="flex text-emerald-600" title="Réussi">
        <CircleCheck className="size-4" aria-hidden />
        <span className="sr-only">Réussi</span>
      </span>
    )
  }
  if (run.conclusion === 'cancelled') {
    return (
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <Ban className="size-4" aria-hidden />
        Annulé
      </span>
    )
  }
  return (
    <span className="flex items-center gap-1.5 text-red-700">
      <CircleX className="size-4" aria-hidden />
      {RUN_LABELS[run.conclusion] ?? run.conclusion}
    </span>
  )
}
