import { ExternalLink as ExternalLinkIcon } from 'lucide-react'
import type { ReactNode } from 'react'

interface ExternalLinkProps {
  href: string
  children: ReactNode
  /** The accessible name, when the visible text alone (`Voir`) doesn't say where it leads. */
  label?: string
}

/** A link that opens in a new tab (GitHub), marked as such by its icon. */
export function ExternalLink({ href, children, label }: ExternalLinkProps) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label={label}
      className="inline-flex items-center gap-1 whitespace-nowrap text-primary hover:underline"
    >
      {children}
      <ExternalLinkIcon className="size-3.5" aria-hidden />
    </a>
  )
}
