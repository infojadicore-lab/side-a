import { z } from 'zod';

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  PORT: z.coerce.number().int().positive().default(3000),
  ALLOWED_ORIGINS: z.string().optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  TIX_AFRICA_EVENT_ID: z.string().optional(),
  TIX_AFRICA_EVENT_URL: z.string().url().optional(),
  MONNIFY_PAYMENT_BASE_URL: z.string().url().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  // Cloudflare R2 (S3-compatible) for edition photos. Optional: the media
  // routes report "storage not configured" until all four are set.
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET: z.string().optional(),
  // Custom S3 endpoint. Falls back to https://<account>.r2.cloudflarestorage.com.
  R2_API_ENDPOINT_URL: z.string().url().optional(),
  // Comma-separated allowlist for /api/admin/* (verified Google email or sub).
  // Unset + production = deny all; unset + dev = open with a warning.
  ADMIN_EMAILS: z.string().optional(),
  // Literal "true"/"false" parsing: z.coerce.boolean() maps "false" to true.
  SERVE_WEB: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  WEB_DIST: z.string().optional(),
  // Supabase PgBouncer (transaction mode, port 6543) rejects prepared statements.
  // Set PG_PREPARE=false when DATABASE_URL points at the pooler; leave unset for
  // direct Postgres connections (local dev, Supabase direct on 5432).
  PG_PREPARE: z.enum(['true', 'false']).optional().default('true'),
});

export type Config = z.infer<typeof envSchema>;

function loadConfig(): Config {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid env: ${details}`);
  }
  return parsed.data;
}

export const config: Config = loadConfig();

export function allowedOrigins(): string[] | undefined {
  if (!config.ALLOWED_ORIGINS) return undefined;
  return config.ALLOWED_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}
