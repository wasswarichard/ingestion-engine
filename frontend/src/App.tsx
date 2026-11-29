/**
 * The root component of the interface. Sits at the top of the React tree,
 * inside the query client that `main.tsx` provides.
 */
import { useQuery } from '@tanstack/react-query'
import { fetchHealth } from './api/health.ts'

/**
 * The page of the application: for now one panel that says whether the API
 * is reachable. Every panel renders its three states explicitly: loading,
 * error with Retry, and data.
 */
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
