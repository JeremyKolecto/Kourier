import { Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'

const COPIED_MS = 1500

/**
 * Copies a commit's title, its git subject with the PR number, and shows a check for a moment.
 * Hidden until its row (`group/commit`) is hovered or the button gets the keyboard focus.
 */
export function CopyCommitTitle({ subject }: { subject: string }) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={copied ? 'Titre copié' : 'Copier le titre du commit'}
      title={copied ? 'Copié' : 'Copier le titre'}
      className="shrink-0 text-muted-foreground opacity-0 group-hover/commit:opacity-100 focus-visible:opacity-100 data-[copied=true]:opacity-100"
      data-copied={copied}
      onClick={() => {
        void navigator.clipboard.writeText(subject).then(() => setCopied(true))
      }}
    >
      {copied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
    </Button>
  )
}
