import 'server-only'

import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import { databaseUrlForEnvironment } from '@/lib/runtime-config'
import * as schema from './schema'

const connectionString = databaseUrlForEnvironment()

export const pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 10_000 })
export const db = drizzle(pool, { schema })
