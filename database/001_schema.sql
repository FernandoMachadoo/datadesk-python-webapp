-- DataDesk: schema PostgreSQL (Neon)
-- Espelha backend/app/models.py. A aplicação também cria as tabelas no boot;
-- este script serve para provisionar o banco manualmente e documentar o modelo.

CREATE TABLE users (
    id            SERIAL PRIMARY KEY,
    name          VARCHAR(120) NOT NULL,
    email         VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX ix_users_email ON users (email);

CREATE TABLE datasets (
    id           SERIAL PRIMARY KEY,
    user_id      INTEGER      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name         VARCHAR(160) NOT NULL,
    row_count    INTEGER      NOT NULL,
    column_count INTEGER      NOT NULL,
    profile      JSON         NOT NULL,
    content      BYTEA        NOT NULL,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX ix_datasets_user_id ON datasets (user_id);
