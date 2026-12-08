import { useQuery } from '@tanstack/react-query'
import { versionOf } from '@server/releases/releases.schemas.ts'
import { useId } from 'react'
import { Badge } from '@/components/ui/badge'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@/components/ui/combobox'
import { Label } from '@/components/ui/label'
import { orpc } from '@/lib/orpc'

interface VersionSelectProps {
  label: string
  /** A release branch; undefined while the releases load. */
  value: string | undefined
  onChange: (branch: string) => void
  /** While a release is being created from it. */
  disabled?: boolean
}

/** Picks a release branch by its version; typing filters the 70-odd releases (`11.2` finds 1.11.2). */
export function VersionSelect({ label, value, onChange, disabled: busy = false }: VersionSelectProps) {
  const id = useId()
  const state = useQuery(orpc.state.queryOptions())
  const branches = state.data?.releases ?? []
  const disabled = busy || branches.length === 0

  function runningOn(branch: string): string | undefined {
    if (branch === state.data?.prod.deployed?.headBranch) return 'prod'
    if (branch === state.data?.staging.deployed?.headBranch) return 'staging'
    return undefined
  }

  return (
    <div className="flex items-center gap-2">
      <Label htmlFor={id} className="font-normal text-muted-foreground">
        {label}
      </Label>
      <Combobox
        items={branches}
        value={value ?? null}
        itemToStringLabel={versionOf}
        // A plain "contains": `11.` lists 1.11.x only (the default fuzzy match also brings 1.12.0, 1.10.x).
        filter={(branch: string, query) => versionOf(branch).includes(query.trim())}
        // Typing then Enter picks the first match.
        autoHighlight
        disabled={disabled}
        onValueChange={(branch) => {
          if (branch) onChange(branch)
        }}
      >
        <ComboboxInput id={id} placeholder="…" disabled={disabled} className="w-32" />
        <ComboboxContent>
          <ComboboxEmpty>Aucune version</ComboboxEmpty>
          <ComboboxList>
            {(branch: string) => (
              <ComboboxItem key={branch} value={branch}>
                {versionOf(branch)}
                {runningOn(branch) && <Badge variant="outline">{runningOn(branch)}</Badge>}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  )
}
