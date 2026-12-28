import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { createApp } from './app.ts'

const port = Number(process.env.PORT ?? 3000)
const { app } = createApp(process.env.DATABASE ?? 'data.db')

app.use('*', serveStatic({ root: './dist' }))
app.get('*', serveStatic({ path: './dist/index.html' }))

serve({ fetch: app.fetch, port }, () => console.log(`Listening on http://localhost:${port}`))
