import 'server-only'

import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import * as schema from './schema'

// SNS_DATABASE_URL is set only for Preview and Development and points at an isolated
// Neon branch. Production has no override and uses the integration-managed DATABASE_URL.
const connectionString = process.env.SNS_DATABASE_URL || process.env.DATABASE_URL

export const pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 10_000 })
export const db = drizzle(pool, { schema })
