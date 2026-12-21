import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { RecentRuns } from '@/components/deployments'
import { Pipeline } from '@/components/pipeline'
import { ReleaseForm } from '@/components/release-form'
import { Button } from '@/components/ui/button'
import { formatTime } from '@/lib/format'
import { orpc } from '@/lib/orpc'

export default function App() {
  // A release created here is the new one to deploy, before the state lists it.
  const [created, setCreated] = useState<string>()
  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <Header />
      <Pipeline created={created} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_26rem]">
        <ReleaseForm onCreated={setCreated} />
        <RecentRuns />
      </div>
    </main>
  )
}

function Header() {
  const queryClient = useQueryClient()
  const state = useQuery(orpc.state.queryOptions())
  const refreshing = useIsFetching({ queryKey: orpc.state.key() }) > 0

  async function refresh() {
    // state runs the git fetch; the pending commits and the diffs read the refs it updates, so they come after.
    await queryClient.invalidateQueries({ queryKey: orpc.state.key() })
    await Promise.all(
      [orpc.pending.key(), orpc.diff.key(), orpc.jiraTickets.key()].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    )
  }

  return (
    <header className="flex items-center justify-between">
      <h1 className="text-xl font-semibold">Kourier</h1>
      <div className="flex items-center gap-3">
        {/* A load takes ~7 s and polling runs during a deploy: how old is what the page shows. */}
        <span className="text-sm text-muted-foreground">
          {state.dataUpdatedAt
            ? `Mis à jour à ${formatTime(state.dataUpdatedAt)}`
            : state.isError
              ? 'Échec du chargement'
              : 'Chargement…'}
        </span>
        <Button variant="outline" disabled={refreshing} onClick={() => void refresh()}>
          <RefreshCw className={refreshing ? 'animate-spin' : undefined} />
          Rafraîchir
        </Button>
      </div>
    </header>
  )
}
