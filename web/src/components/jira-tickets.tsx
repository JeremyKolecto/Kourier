import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { EnvDeploys } from '@server/deployments/deployments.schemas.ts'
import { READY } from '@server/jira/jira-rules.ts'
import type { JiraTicket } from '@server/jira/jira.schemas.ts'
import { CircleCheck, TriangleAlert } from 'lucide-react'
import { useEffect } from 'react'
import { CommitList } from '@/components/commits'
import { ErrorAlert } from '@/components/error-alert'
import { ExternalLink } from '@/components/external-link'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { orpc } from '@/lib/orpc'

const NOT_CONFIGURED = 'Jira non configuré : ajoutez JIRA_EMAIL et JIRA_API_TOKEN'

// The prod releases this page load already sent to Jira: once each, so a lasting error (rights, expired token)
// doesn't send them again on every reload of the state. "Réessayer" sends again.
const sentToJira = new Set<string>()

interface JiraTicketListProps {
  tickets: JiraTicket[]
  /** Flags the tickets still to do that are not waiting for a release: often another PR of theirs isn't shipped. */
  warnNotReady?: boolean
}

export function JiraTicketList({ tickets, warnNotReady = false }: JiraTicketListProps) {
  if (tickets.length === 0) return <p className="text-muted-foreground">Aucun ticket.</p>
  return (
    <ul className="max-h-72 space-y-1.5 overflow-y-auto">
      {tickets.map((ticket) => (
        <li key={ticket.key}>
          <div className="flex items-center gap-3">
            <ExternalLink href={ticket.url}>{ticket.key}</ExternalLink>
            <span className="line-clamp-1 min-w-0 break-words" title={ticket.summary ?? undefined}>
              {ticket.summary ?? <span className="text-muted-foreground">Introuvable dans Jira</span>}
            </span>
            {ticket.status && (
              <span className="ml-auto flex shrink-0 items-center gap-1 text-sm text-muted-foreground">
                {warnNotReady && ticket.state === 'todo' && ticket.status !== READY && (
                  <span title={`Pas en « ${READY} » : une autre PR du ticket n'est peut-être pas livrée`}>
                    <TriangleAlert className="size-4 text-amber-600" aria-hidden />
                    <span className="sr-only">Attention :</span>
                  </span>
                )}
                {ticket.status}
              </span>
            )}
          </div>
          {ticket.state === 'skipped' && (
            <p className="text-sm text-amber-700">Non déplacé : pas en « {READY} »</p>
          )}
          {ticket.error && <p className="text-sm text-red-700">{ticket.error}</p>}
        </li>
      ))}
    </ul>
  )
}

/** In the prod dialog: the tickets this release will move to Released, before the version is retyped. */
export function ReleaseTicketsPreview({ base, head }: { base: string; head: string }) {
  const tickets = useQuery(orpc.jiraTickets.queryOptions({ input: { base, head } }))
  if (tickets.isError) return <ErrorAlert error={tickets.error} />
  if (!tickets.data) return <Skeleton className="h-16 w-full" />
  if (!tickets.data.configured) return <p className="text-muted-foreground">{NOT_CONFIGURED}</p>
  const { version, tickets: list, commitsWithoutTicket } = tickets.data
  return (
    <div className="space-y-2">
      <p>
        <strong>Tickets → Released</strong>, version {version}
      </p>
      <JiraTicketList tickets={list} warnNotReady />
      {commitsWithoutTicket.length > 0 && (
        <>
          <p className="text-muted-foreground">Commits sans ticket</p>
          <CommitList commits={commitsWithoutTicket} />
        </>
      )}
    </div>
  )
}

/**
 * In the Prod card: the tickets of the release in prod. Once it succeeded, the page sends the ones still to do to
 * Jira by itself, which also catches up a deploy that finished while the page was closed.
 */
export function ProdJira({ prod }: { prod: EnvDeploys }) {
  const queryClient = useQueryClient()
  const head = prod.deployed?.headBranch
  const base = prod.previous
  const input = head && base ? { base, head } : undefined
  const tickets = useQuery(orpc.jiraTickets.queryOptions({ input: input ?? skipToken }))
  const release = useMutation(
    orpc.jiraRelease.mutationOptions({
      onSuccess: (result, variables) => {
        queryClient.setQueryData(orpc.jiraTickets.queryKey({ input: variables }), result)
      },
    }),
  )
  const { mutate } = release
  const hasTodo = tickets.data?.configured === true && tickets.data.tickets.some((ticket) => ticket.state === 'todo')

  useEffect(() => {
    if (!base || !head || !hasTodo || sentToJira.has(head)) return
    sentToJira.add(head)
    mutate({ base, head })
  }, [base, head, hasTodo, mutate])

  if (!head) return null
  if (!base) return <p className="text-sm text-muted-foreground">Prod précédente inconnue : tickets Jira non calculés</p>
  if (tickets.isError) return <ErrorAlert error={tickets.error} />
  if (!tickets.data) return <Skeleton className="h-10 w-full" />
  if (!tickets.data.configured) return <p className="text-sm text-muted-foreground">{NOT_CONFIGURED}</p>

  return (
    <div className="space-y-2 text-sm">
      <p className="font-medium">Jira · {tickets.data.version}</p>
      {release.isPending ? (
        <p className="flex items-center gap-2 text-muted-foreground">
          <Spinner aria-hidden />
          Mise à jour de Jira…
        </p>
      ) : (
        !hasTodo && (
          <p className="flex items-center gap-1.5 text-emerald-700">
            <CircleCheck className="size-4" aria-hidden />
            Jira à jour
          </p>
        )
      )}
      {release.isError && <ErrorAlert error={release.error} />}
      <JiraTicketList tickets={tickets.data.tickets} />
      {(hasTodo || tickets.data.tickets.some((ticket) => ticket.error)) && !release.isPending && sentToJira.has(head) && (
        <Button variant="outline" size="sm" onClick={() => mutate({ base, head })}>
          Réessayer
        </Button>
      )}
    </div>
  )
}
