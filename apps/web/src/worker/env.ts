import type { D1Database, Fetcher, R2Bucket } from "@cloudflare/workers-types"

export interface Env {
  readonly DB: D1Database
  readonly FILES: R2Bucket
  readonly ASSETS: Fetcher
  readonly ARTIFLOW_OWNER_SECRET?: string
  readonly MAX_FILES_PER_ARTIFACT?: string
}
