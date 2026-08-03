-- +goose Up
CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    nickname text NOT NULL,
    color text NOT NULL,
    token_hash bytea NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE boards (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE board_members (
    board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (board_id, user_id)
);

CREATE TABLE places (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    google_place_id text NOT NULL UNIQUE,
    name text NOT NULL,
    address text NOT NULL DEFAULT '',
    lat double precision NOT NULL,
    lng double precision NOT NULL,
    category text NOT NULL DEFAULT '',
    fetched_at timestamptz NOT NULL DEFAULT now()
);

CREATE TYPE pin_state AS ENUM ('trace', 'pinned');

CREATE TABLE pins (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    place_id bigint NOT NULL REFERENCES places(id),
    state pin_state NOT NULL DEFAULT 'trace',
    first_viewed_by uuid NOT NULL REFERENCES users(id),
    pinned_by uuid REFERENCES users(id),
    pinned_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (board_id, place_id)
);

CREATE TABLE favorites (
    pin_id bigint NOT NULL REFERENCES pins(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (pin_id, user_id)
);

CREATE TABLE search_logs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    query text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_pins_board ON pins (board_id);
CREATE INDEX idx_search_logs_board ON search_logs (board_id, created_at DESC);

-- +goose Down
DROP TABLE search_logs;
DROP TABLE favorites;
DROP TABLE pins;
DROP TYPE pin_state;
DROP TABLE places;
DROP TABLE board_members;
DROP TABLE boards;
DROP TABLE users;
