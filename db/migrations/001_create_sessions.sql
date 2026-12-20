-- 001: anonymous sessions.
-- The browser only receives the opaque token; this table stores its SHA-256 digest.
-- Apply against the live database with: npm run db:migrate

CREATE TABLE IF NOT EXISTS diet.sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES diet.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sessions_token_hash_check CHECK (length(token_hash) = 64),
  CONSTRAINT sessions_expiry_check CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS sessions_user_idx ON diet.sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON diet.sessions (expires_at);

ALTER TABLE diet.sessions ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE diet.sessions IS 'Anonymous browser sessions. token_hash is SHA-256 of the HttpOnly cookie value.';
