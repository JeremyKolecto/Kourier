import { skipToken, useQuery } from '@tanstack/react-query'
import type { DeployEnv, EnvDeploys } from '@server/deployments/deployments.schemas.ts'
import type { Commit } from '@server/git/git.schemas.ts'
import { dropShipped } from '@server/releases/release-rules.ts'
import { versionOf } from '@server/releases/releases.schemas.ts'
import { ArrowRight, ChevronRight, CircleCheck, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { CommitList } from '@/components/commits'
import { DeployDialog, RunStatus } from '@/components/deployments'
import { ErrorAlert } from '@/components/error-alert'
import { ProdJira } from '@/components/jira-tickets'
import { ExternalLink } from '@/components/external-link'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { countCommits, formatDayTime } from '@/lib/format'
import { orpc } from '@/lib/orpc'
import { useDeploy, useDeployStarts, useIsDeploying, WATCH_NEW_RUN_MS } from '@/lib/use-deploy'
import type { Deploy, DeployStart } from '@/lib/use-deploy'

interface PipelineProps {
  /** The release just created on the page, before the state lists it. */
  created: string | undefined
}

/**
 * New release → staging → prod: each card deploys its release to the next one, and the arrow between them counts the
 * commits it adds. Another version (a rollback, a redeploy) goes through a card's "Autre version…".
 */
export function Pipeline({ created }: PipelineProps) {
  const state = useQuery(orpc.state.queryOptions())
  const loading = state.isPending
  const prod = state.data?.prod
  const staging = state.data?.staging
  const prodBranch = prod?.deployed?.headBranch
  const stagingBranch = staging?.deployed?.headBranch
  // The highest release, until it runs on staging or prod.
  const highest = created ?? state.data?.releases[0]
  const newRelease = highest === stagingBranch || highest === prodBranch ? undefined : highest

  const newAdds = useAdded(stagingBranch ?? prodBranch, newRelease)
  const newLacks = useAdded(newRelease, stagingBranch)
  const stagingAdds = useAdded(prodBranch, stagingBranch)
  // One deploy per environment at a time: every button that deploys to it waits.
  const starts = useDeployStarts()
  const stagingBusy = isBusy('staging', staging, starts)
  const prodBusy = isBusy('prod', prod, starts)

  return (
    <section className="space-y-3">
      {state.isError && <ErrorAlert error={state.error} />}
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)]">
        {/* Remounted per release: the previous one's "lancé" doesn't carry over. */}
        <NewReleaseCard
          key={newRelease}
          branch={newRelease}
          loading={loading}
          loaded={state.data !== undefined}
          staging={staging}
          stagingBusy={stagingBusy}
          adds={newAdds}
          lacks={newLacks}
        />
        <Arrow gap={newAdds} />
        <StagingCard
          staging={staging}
          prod={prod}
          stagingBusy={stagingBusy}
          prodBusy={prodBusy}
          loading={loading}
          adds={stagingAdds}
        />
        <Arrow gap={stagingAdds} />
        <ProdCard prod={prod} busy={prodBusy} loading={loading} />
      </div>
    </section>
  )
}

interface Gap {
  /** undefined while loading. */
  commits: Commit[] | undefined
  compareUrl: string | undefined
  error: Error | null
}

/**
 * The commits `head` has and `base` doesn't, by PR: two releases cut from prod each carry their own cherry-pick of a
 * PR, under different shas. null without both branches.
 */
function useAdded(base: string | undefined, head: string | undefined): Gap | null {
  const input = base && head && base !== head ? { base, head } : undefined
  const headOnly = useQuery(orpc.diff.queryOptions({ input: input ?? skipToken }))
  const baseOnly = useQuery(orpc.diff.queryOptions({ input: input ? { base: input.head, head: input.base } : skipToken }))
  if (!base || !head) return null
  if (!input) return { commits: [], compareUrl: undefined, error: null }
  return {
    commits: headOnly.data && baseOnly.data ? dropShipped(headOnly.data.commits, baseOnly.data.commits) : undefined,
    compareUrl: headOnly.data?.compareUrl,
    error: headOnly.error ?? baseOnly.error,
  }
}

/** Points to the next environment; above it, what the left card adds (also in the card, so hidden from readers). */
function Arrow({ gap }: { gap: Gap | null }) {
  return (
    <div aria-hidden className="flex flex-col items-center justify-center gap-1 px-3 text-muted-foreground">
      <span className="h-5 text-sm font-medium tabular-nums">{gap?.commits ? `+${gap.commits.length}` : ''}</span>
      <ArrowRight className="size-5" />
    </div>
  )
}

interface NewReleaseCardProps {
  /** The highest release, when it runs on neither staging nor prod. */
  branch: string | undefined
  loading: boolean
  /** False while loading, and when the state failed to load: the card can't say there is no release. */
  loaded: boolean
  staging: EnvDeploys | undefined
  stagingBusy: boolean
  /** What it adds to staging (to prod when staging is unknown), and what it lacks from staging. */
  adds: Gap | null
  lacks: Gap | null
}

function NewReleaseCard({ branch, loading, loaded, staging, stagingBusy, adds, lacks }: NewReleaseCardProps) {
  const deploy = useDeploy()
  const deploying = useIsDeploying()
  const stagingBranch = staging?.deployed?.headBranch
  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-normal text-muted-foreground">Nouvelle release</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        {loaded && !branch ? (
          <Empty className="p-0">
            <EmptyHeader>
              <EmptyTitle>Aucune release en attente</EmptyTitle>
              <EmptyDescription>Créez-la depuis « À livrer ».</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <>
            <Version branch={branch} loading={loading} />
            {adds && (
              <CommitsGap
                gap={adds}
                label={(count) => `${countCommits(count)} de plus que ${stagingBranch ? 'staging' : 'la prod'}`}
              />
            )}
            {/* Cut from prod while staging runs another release: deploying it drops those commits from staging. */}
            {stagingBranch && lacks?.commits && lacks.commits.length > 0 && (
              <p className="flex items-center gap-1.5 text-amber-700">
                <TriangleAlert className="size-4 shrink-0" aria-hidden />
                Sans {countCommits(lacks.commits.length)} de {versionOf(stagingBranch)} (staging)
              </p>
            )}
            {branch && (
              <Button
                className="mt-auto"
                disabled={deploying || stagingBusy}
                onClick={() => deploy.mutate({ branch, env: 'staging' })}
              >
                Passer {versionOf(branch)} en staging
              </Button>
            )}
            <DeployFeedback deploy={deploy} dialogOpen={false} />
          </>
        )}
      </CardContent>
    </Card>
  )
}

interface StagingCardProps {
  staging: EnvDeploys | undefined
  prod: EnvDeploys | undefined
  stagingBusy: boolean
  prodBusy: boolean
  loading: boolean
  /** What staging adds to prod. */
  adds: Gap | null
}

function StagingCard({ staging, prod, stagingBusy, prodBusy, loading, adds }: StagingCardProps) {
  const deploy = useDeploy()
  const deploying = useIsDeploying()
  const [dialog, setDialog] = useState<'promote' | 'other'>()
  const branch = staging?.deployed?.headBranch
  const onProd = branch !== undefined && branch === prod?.deployed?.headBranch
  // Prod only gets what runs on staging: the newest staging run is the successful one, nothing going or failed since.
  const verified = !!staging?.deployed && staging.latest?.databaseId === staging.deployed.databaseId

  function openDialog(next: 'promote' | 'other') {
    // The dialog shows this deploy's error, not the previous one's.
    deploy.reset()
    setDialog(next)
  }

  return (
    <Card>
      <EnvHeader label="Staging" deploys={staging} />
      <CardContent className="flex flex-1 flex-col gap-3">
        <Version branch={branch} loading={loading} unknown={staging?.deployed === null} />
        {staging && <LatestRun env="staging" deploys={staging} />}
        {adds && <CommitsGap gap={adds} label={(count) => `${countCommits(count)} de plus que la prod`} />}
        {/* No action before the state loads; nothing to pass to prod while staging's release is unknown. */}
        {staging && (
          <div className="mt-auto grid gap-2">
            {branch &&
              (onProd ? (
                <p className="text-muted-foreground">Déjà en prod</p>
              ) : (
                // Prod, the risky one, doesn't draw the eye.
                <Button
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  disabled={!verified || stagingBusy || prodBusy || deploying}
                  onClick={() => openDialog('promote')}
                >
                  Passer {versionOf(branch)} en prod…
                </Button>
              ))}
            <OtherVersionButton disabled={deploying || stagingBusy} onClick={() => openDialog('other')} />
          </div>
        )}
        <DeployFeedback deploy={deploy} dialogOpen={dialog !== undefined} />
      </CardContent>
      {branch && (
        <DeployDialog
          env="prod"
          branch={branch}
          open={dialog === 'promote'}
          onOpenChange={(open) => setDialog(open ? 'promote' : undefined)}
          deploy={deploy}
        />
      )}
      <DeployDialog
        env="staging"
        open={dialog === 'other'}
        onOpenChange={(open) => setDialog(open ? 'other' : undefined)}
        deploy={deploy}
      />
    </Card>
  )
}

interface ProdCardProps {
  prod: EnvDeploys | undefined
  busy: boolean
  loading: boolean
}

function ProdCard({ prod, busy, loading }: ProdCardProps) {
  const deploy = useDeploy()
  const deploying = useIsDeploying()
  const [dialogOpen, setDialogOpen] = useState(false)
  return (
    <Card>
      <EnvHeader label="Prod" deploys={prod} />
      <CardContent className="flex flex-1 flex-col gap-3">
        <Version branch={prod?.deployed?.headBranch} loading={loading} unknown={prod?.deployed === null} />
        {prod && <LatestRun env="prod" deploys={prod} />}
        {prod && <ProdJira prod={prod} />}
        {prod && (
          <div className="mt-auto">
            <OtherVersionButton
              disabled={deploying || busy}
              onClick={() => {
                deploy.reset()
                setDialogOpen(true)
              }}
            />
          </div>
        )}
        <DeployFeedback deploy={deploy} dialogOpen={dialogOpen} />
      </CardContent>
      <DeployDialog env="prod" open={dialogOpen} onOpenChange={setDialogOpen} deploy={deploy} />
    </Card>
  )
}

/** The environment's name, and when its release was deployed. */
function EnvHeader({ label, deploys }: { label: string; deploys: EnvDeploys | undefined }) {
  const deployed = deploys?.deployed
  return (
    // The date in the title's row, not a CardAction: its two rows would push the version below the new release's.
    <CardHeader>
      <CardTitle className="flex items-center justify-between gap-2 font-normal text-muted-foreground">
        {label}
        {deployed && (
          <span className="flex items-center gap-1 text-sm">
            <CircleCheck className="size-4 text-emerald-600" aria-hidden />
            <span className="sr-only">Déployée le</span>
            {formatDayTime(deployed.createdAt)}
          </span>
        )}
      </CardTitle>
    </CardHeader>
  )
}

interface VersionProps {
  branch: string | undefined
  loading: boolean
  /** No successful deploy found. */
  unknown?: boolean
}

function Version({ branch, loading, unknown = false }: VersionProps) {
  if (loading) return <Skeleton className="h-8 w-20" />
  if (unknown) {
    return (
      <div className="text-2xl font-semibold" title="Aucun déploiement réussi trouvé">
        inconnue
      </div>
    )
  }
  // undefined: the state failed to load, its error shows above the cards.
  return (
    <div className="text-2xl font-semibold" title={branch}>
      {branch ? versionOf(branch) : '—'}
    </div>
  )
}

/** The newest run when it isn't the deployed one: still going, failed or cancelled. */
function LatestRun({ env, deploys }: { env: DeployEnv; deploys: EnvDeploys }) {
  const { latest, deployed } = deploys
  if (!latest || latest.databaseId === deployed?.databaseId) return null
  const version = versionOf(latest.headBranch)
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-medium">{version}</span>
      <RunStatus run={latest} />
      <ExternalLink href={latest.url} label={`Run ${version} en ${env} sur GitHub`}>
        Voir
      </ExternalLink>
    </div>
  )
}

/** Whether a deploy to `env` is going: its newest run, or a start from the page whose run isn't on GitHub yet. */
function isBusy(env: DeployEnv, deploys: EnvDeploys | undefined, starts: DeployStart[]): boolean {
  if (deploys?.latest && deploys.latest.status !== 'completed') return true
  return starts.some((start) => start.env === env && awaitsRun(start.at, deploys))
}

/**
 * A start less than WATCH_NEW_RUN_MS old, and newer than the env's newest run: its own run isn't listed yet.
 * ponytail: compares the page's clock with GitHub's; if they disagree by more than the start's ~1 s, the start lasts
 * the whole WATCH_NEW_RUN_MS. Remember the newest run's id at the start if that shows.
 */
function awaitsRun(startedAt: number, deploys: EnvDeploys | undefined): boolean {
  const newestRunAt = deploys?.latest ? Date.parse(deploys.latest.createdAt) : 0
  return Date.now() - startedAt < WATCH_NEW_RUN_MS && newestRunAt < startedAt
}

interface CommitsGapProps {
  gap: Gap
  /** The toggle's text, from the number of commits. */
  label: (count: number) => string
}

/** A number of commits that unfolds into their list, with GitHub's compare link. */
function CommitsGap({ gap, label }: CommitsGapProps) {
  if (gap.error) return <ErrorAlert error={gap.error} />
  // The toggle and its loading skeleton have the same height: nothing moves when the commits arrive.
  if (!gap.commits) return <Skeleton className="h-5 w-40" />
  if (gap.commits.length === 0) return null
  return (
    <Collapsible>
      <CollapsibleTrigger render={<Button variant="link" className="h-5 justify-start p-0" />}>
        <ChevronRight className="transition-transform group-data-[panel-open]/button:rotate-90" aria-hidden />
        {label(gap.commits.length)}
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-2 pt-2">
        <CommitList commits={gap.commits} />
        {gap.compareUrl && <ExternalLink href={gap.compareUrl}>Comparer sur GitHub</ExternalLink>}
      </CollapsibleContent>
    </Collapsible>
  )
}

function OtherVersionButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return (
    <Button variant="link" className="h-auto justify-self-start p-0" disabled={disabled} onClick={onClick}>
      Autre version…
    </Button>
  )
}

/**
 * How the card's last deploy start went; while a dialog is open, it shows the error itself. A started deploy shows
 * until its run is listed: from then on, the run's line in the target environment's card follows it.
 */
function DeployFeedback({ deploy, dialogOpen }: { deploy: Deploy; dialogOpen: boolean }) {
  const state = useQuery(orpc.state.queryOptions())
  if (deploy.isPending) {
    return (
      <p className="flex items-center gap-2 text-muted-foreground">
        <Spinner aria-hidden />
        Lancement du déploiement…
      </p>
    )
  }
  if (deploy.isError) return dialogOpen ? null : <ErrorAlert error={deploy.error} />
  if (deploy.isSuccess && awaitsRun(deploy.submittedAt, state.data?.[deploy.variables.env])) {
    return (
      <p className="flex items-center gap-1.5 text-emerald-700">
        <CircleCheck className="size-4" aria-hidden />
        Déploiement {deploy.variables.env} de {versionOf(deploy.variables.branch)} lancé
      </p>
    )
  }
  return null
}
