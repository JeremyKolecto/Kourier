/** `3 déc.`, for a commit's author date (YYYY-MM-DD). */
export function formatDay(date: string): string {
  return new Date(`${date}T00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
}

/** `3 déc., 17:17`, for a timestamp, in local time. */
export function formatDayTime(timestamp: string): string {
  return new Date(timestamp).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/** `1 commit`, `3 commits`. */
export function countCommits(count: number): string {
  return `${count} commit${count > 1 ? 's' : ''}`
}

/** `17:17`, for a Date.now() timestamp. */
export function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
}
