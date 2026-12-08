import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

const root = document.getElementById('root')
if (!root) throw new Error('index.html has no #root element')

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // A failed request is a git or gh error (or a 400): retrying doesn't help, and /api/state takes seconds.
      retry: false,
      // Loading the state runs git fetch and gh: reload on demand (Rafraîchir) or while a deploy runs, not on focus.
      refetchOnWindowFocus: false,
    },
  },
})

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
)
