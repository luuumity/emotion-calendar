import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import cookieParser from 'cookie-parser'
import { attachUser } from './auth.js'
import authRoutes from './routes/auth.js'
import recordRoutes from './routes/records.js'
import accessRoutes from './routes/access.js'
import pushRoutes from './routes/push.js'
import factsRoutes from './routes/facts.js'
import tagsRoutes from './routes/tags.js'
import insightsRoutes from './routes/insights.js'
import chatRoutes from './routes/chat.js'
import chatShareRoutes from './routes/chat-shares.js'
import publicShareRoutes from './routes/public-shares.js'
import proposalRoutes from './routes/proposals.js'
import usageRoutes from './routes/usage.js'
import { startReminderScheduler } from './push.js'
import { startInsightScheduler } from './lib/insight-scheduler.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const app = express()
const port = Number(process.env.PORT || 3001)
const host = process.env.HOST || '0.0.0.0'

app.set('trust proxy', 1)
app.disable('x-powered-by')
app.use(express.json({ limit: '100kb' }))
app.use(cookieParser())
app.use(attachUser)

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'same-origin')
  res.setHeader('X-Frame-Options', 'DENY')
  next()
})

app.get('/api/health', (_req, res) => res.json({ ok: true }))
app.get('/api/config', (_req, res) => {
  res.json({
    allowRegistration: process.env.ALLOW_REGISTRATION !== '0',
    allowPublicShare: process.env.ALLOW_PUBLIC_SHARE !== '0',
    icpNumber: process.env.ICP_NUMBER || ''
  })
})
app.use('/api/auth', authRoutes)
app.use('/api/records', recordRoutes)
app.use('/api/access', accessRoutes)
app.use('/api/push', pushRoutes)
app.use('/api/facts', factsRoutes)
app.use('/api/tags', tagsRoutes)
app.use('/api/insights', insightsRoutes)
app.use('/api/chat', chatShareRoutes)
app.use('/api/chat', chatRoutes)
app.use('/api/proposals', proposalRoutes)
app.use('/api/usage', usageRoutes)
app.use('/api/public', publicShareRoutes)

app.use('/api', (_req, res) => res.status(404).json({ error: '接口不存在' }))

const clientDist = path.resolve(__dirname, '../../client/dist')
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist, { index: false, maxAge: '7d' }))
  app.get('*', (req, res) => {
    // 分享页是公开链接，不参与搜索收录
    if (req.path.startsWith('/s/')) res.setHeader('X-Robots-Tag', 'noindex, nofollow')
    res.sendFile(path.join(clientDist, 'index.html'))
  })
} else {
  app.get('*', (_req, res) => {
    res.status(503).send('前端尚未构建。开发环境请运行 npm run dev，生产环境请先 npm run build。')
  })
}

app.use((err, _req, res, _next) => {
  console.error(err)
  res.status(500).json({ error: '服务器出了点问题，稍后再试' })
})

app.listen(port, host, () => {
  console.log(`emotion-calendar server listening on http://${host}:${port}`)
  startReminderScheduler()
  startInsightScheduler()
})
