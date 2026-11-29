import { useQuery } from '@tanstack/react-query'
import { fetchHealth } from './api/health.ts'

// The first screen only proves that the browser reaches the API. Every
// panel that follows renders the same three states explicitly: loading,
// error with Retry, and data (CLAUDE.md section 2).
function App() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    retry: false,
  })

  return (
    <main className="page">
      <h1>Ingestion engine</h1>
      <p className="lead">Nordlicht Werkzeuge GmbH: migration of the books</p>

      <section className="panel" aria-labelledby="system-status">
        <h2 id="system-status">System status</h2>
        {health.isPending && <p role="status">Checking the API…</p>}
        {health.isError && (
          <div role="alert">
            <p>The API is not reachable. Nothing has been changed.</p>
            <button type="button" onClick={() => void health.refetch()}>
              Retry
            </button>
          </div>
        )}
        {health.isSuccess && (
          <p role="status">The API is running. No export has been loaded yet.</p>
        )}
      </section>
    </main>
  )
}

export default App
