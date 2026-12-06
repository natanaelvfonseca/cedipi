CREATE TABLE IF NOT EXISTS cedipi_agenda_policies (
  id integer PRIMARY KEY CHECK (id = 1),
  revision integer NOT NULL DEFAULT 0,
  draft jsonb,
  active jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO cedipi_agenda_policies (id) VALUES (1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS cedipi_agenda_policy_history (
  id bigserial PRIMARY KEY,
  revision integer NOT NULL UNIQUE,
  action varchar(20) NOT NULL CHECK (action IN ('draft','approve')),
  actor_id text NOT NULL,
  policy jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
