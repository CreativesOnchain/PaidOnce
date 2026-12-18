// Netlify invokes this on the published site at minutes 00, 10, 20, 30, 40 and 50 UTC.
export const config = { schedule: '*/10 * * * *' }

export default async function checkFiber(_request, context) {
  // A fork must opt in to checking its own service.
  if (context.site.name !== 'paidonce-fiber') return

  const start = Date.now()
  const response = await fetch('https://paidonce-fiber.onrender.com/healthz', {
    headers: { Accept: 'application/json', 'User-Agent': 'PaidOnce-Readiness/1.0' },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  })
  if (!response.ok) throw new Error('Fiber health check returned HTTP ' + response.status)

  const { status } = await response.json()
  if (status !== 'ready' && status !== 'starting') {
    throw new Error('The test shop has no active Fiber channel')
  }
  console.info('Fiber channel', status, Date.now() - start, 'ms')
}
