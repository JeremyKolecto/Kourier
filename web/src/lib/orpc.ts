import { createORPCClient, ORPCError } from '@orpc/client'
import { getMalformedResponseErrorCode } from '@orpc/client/standard'
import type { ContractRouterClient } from '@orpc/contract'
import type { JsonifiedClient } from '@orpc/openapi-client'
import { OpenAPILink } from '@orpc/openapi-client/fetch'
import { createTanstackQueryUtils } from '@orpc/tanstack-query'
import { contract, errorBodySchema } from '@server/contract.ts'

const link = new OpenAPILink(contract, {
  url: window.location.origin,
  // The API answers errors with Nest's body, not oRPC's: keep its message (git's, when a command fails).
  customErrorResponseBodyDecoder: (body, response) => {
    const nestError = errorBodySchema.safeParse(body)
    if (!nestError.success) return null
    return new ORPCError(getMalformedResponseErrorCode(response.status), {
      status: response.status,
      message: [nestError.data.message].flat().join(' ; '),
    })
  },
})

const client: JsonifiedClient<ContractRouterClient<typeof contract>> = createORPCClient(link)

/** Query and mutation options for every API route, typed from the contract: `useQuery(orpc.state.queryOptions())`. */
export const orpc = createTanstackQueryUtils(client)
