import { useIsMutating, useMutation, useMutationState, useQueryClient } from '@tanstack/react-query'
import { deploySchema } from '@server/deployments/deployments.schemas.ts'
import type { DeployEnv } from '@server/deployments/deployments.schemas.ts'
import { orpc } from '@/lib/orpc'

// A new run takes a few seconds to show up on GitHub: until then, the page counts its deploy as starting.
export const WATCH_NEW_RUN_MS = 30_000

/**
 * Starts a deploy, then reloads the state. RecentRuns follows the run from there,
 * whichever card's button or dialog started it.
 */
export function useDeploy() {
  const queryClient = useQueryClient()
  return useMutation(
    orpc.deploy.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: orpc.state.key() })
      },
    }),
  )
}

/** Whether any button of the page is starting a deploy: they all wait for it, one deploy at a time. */
export function useIsDeploying(): boolean {
  return useIsMutating({ mutationKey: orpc.deploy.mutationKey() }) > 0
}

/** A deploy started from a card, which shows how the start went. */
export type Deploy = ReturnType<typeof useDeploy>

export interface DeployStart {
  env: DeployEnv
  /** When it was sent, Date.now(). */
  at: number
}

/** The deploys the page started successfully, whichever card or dialog started them. */
export function useDeployStarts(): DeployStart[] {
  return useMutationState({
    filters: { mutationKey: orpc.deploy.mutationKey(), status: 'success' },
    select: (mutation) => ({ env: deploySchema.parse(mutation.state.variables).env, at: mutation.state.submittedAt }),
  })
}
