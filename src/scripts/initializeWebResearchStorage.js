// Maintained explicit Dev/Test setup. Never import from startup or request handlers.
import mongoose from 'mongoose'
import env from '../config/env.js'
import WebResearchRun from '../models/WebResearchRun.js'

if (env.appEnv !== 'development' && process.env.APP_ENV !== 'development') throw new Error('Development/Test only.')
if (!process.argv.includes('--apply')) throw new Error('Use --apply to create only web_research_runs and its four indexes.')
try {
  await mongoose.connect(env.mongoUri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 10000 })
  const name = WebResearchRun.collection.name
  const exists = await mongoose.connection.db.listCollections({ name }, { nameOnly: true }).hasNext()
  if (!exists) await mongoose.connection.db.createCollection(name)
  for (const [key, options] of WebResearchRun.schema.indexes()) await WebResearchRun.collection.createIndex(key, options)
  const indexes = await WebResearchRun.collection.indexes()
  console.log(JSON.stringify({ collection: name, createdCollection: !exists, indexes: indexes.map(({ name, key, unique, partialFilterExpression }) => ({ name, key, unique, partialFilterExpression })) }))
} finally { await mongoose.disconnect() }
