import { readFile } from 'node:fs/promises'
import { Router } from 'express'
import authJwt from '../middleware/authJwt.js'
import loadScopes from '../middleware/loadScopes.js'
import { requirePlatformRole } from '../middleware/authorize.js'

const articles = new Map([
  ['framework-package-editor', new URL('../help/framework-package-editor.md', import.meta.url)],
  ['ui-contract-editor', new URL('../help/ui-contract-editor.md', import.meta.url)],
  ['discovery-evidence-readiness', new URL('../help/discovery-evidence-readiness.md', import.meta.url)],
])

const router = Router()
router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store')
  res.vary('Authorization')
  next()
}, authJwt, loadScopes, requirePlatformRole('SUPER_ADMIN'))

router.get('/:slug', async (req, res) => {
  const { slug } = req.params
  const file = articles.get(slug)
  if (!file) return res.status(404).json({
    error: { code: 'NOT_FOUND', message: 'Help article not found.', requestId: req.requestId },
  })
  try {
    const source = await readFile(file, 'utf8')
    return res.json({ data: { slug, source } })
  } catch {
    return res.status(503).json({
      error: { code: 'HELP_UNAVAILABLE', message: 'Help article unavailable.', requestId: req.requestId },
    })
  }
})

export default router
