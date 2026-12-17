import { jest } from '@jest/globals'
import express from 'express'
import request from 'supertest'
import requestContext from '../middleware/requestContext.js'
import tokenService from '../services/tokenService.js'
import performanceCacheService from '../services/performanceCacheService.js'
import editorHelp from '../routes/editorHelp.routes.js'

const app = express()
app.use(requestContext, editorHelp)
app.use((err, req, res, next) => res.status(500).json({ error: 'Unavailable' }))

const article = '/framework-package-editor'
const read = path => request(app).get(path).set('Authorization', 'Bearer fixture')

beforeEach(() => {
  jest.spyOn(tokenService, 'isTokenBlacklisted').mockResolvedValue(false)
  jest.spyOn(tokenService, 'verifyAccessToken').mockReturnValue({ userId: 'help-test' })
  jest.spyOn(performanceCacheService, 'getUserPermissions').mockResolvedValue({
    isActive: true, platformRoles: ['SUPER_ADMIN'],
  })
})
afterEach(() => jest.restoreAllMocks())

it('denies anonymous requests before serving content', async () => {
  await request(app).get(article).expect(401).expect('Cache-Control', 'private, no-store')
})
it('denies customer roles', async () => {
  performanceCacheService.getUserPermissions.mockResolvedValue({ isActive: true, platformRoles: [] })
  await read(article).expect(403).expect('Cache-Control', 'private, no-store')
})
it.each(['token', 'scopes'])('fails closed if %s rejects', async dependency => {
  const lookup = dependency === 'token' ? tokenService.isTokenBlacklisted : performanceCacheService.getUserPermissions
  lookup.mockRejectedValue(new Error('unavailable'))
  const response = await read(article).expect(500)
  expect(response.body.data).toBeUndefined()
})
it('rejects unlisted topics', async () => {
  await read('/constructor').expect(404)
})
it.each(['framework-package-editor', 'ui-contract-editor', 'discovery-evidence-readiness'])('serves only the selected article %s', async slug => {
  const response = await read('/' + slug).expect(200).expect('Cache-Control', 'private, no-store')
  expect(response.body.data.slug).toBe(slug)
  expect(response.body.data.source).toContain('For Super Admins')
  expect(response.body.data.source).not.toMatch(/Development\/Test|localhost|@storylineos/i)
  expect(response.body.data.source).toMatch(/^# /)
})
