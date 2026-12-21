import { CircleAlert } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'

/** A failed request: the API's message (git's or gh's when a command failed). */
export function ErrorAlert({ error }: { error: Error }) {
  return (
    <Alert variant="destructive">
      <CircleAlert />
      <AlertDescription className="whitespace-pre-wrap wrap-anywhere">{error.message}</AlertDescription>
    </Alert>
  )
}
