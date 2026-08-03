-- +goose Up
ALTER TABLE pins
    ADD COLUMN bucket text NOT NULL DEFAULT 'inbox'
        CHECK (bucket IN ('inbox', 'candidate', 'selected', 'later', 'excluded')),
    ADD COLUMN planning_category text NOT NULL DEFAULT 'other'
        CHECK (planning_category IN ('food', 'cafe', 'drink', 'activity', 'stay', 'other')),
    ADD COLUMN planning_updated_by uuid REFERENCES users(id),
    ADD COLUMN planning_updated_at timestamptz;

CREATE TABLE pin_evaluations (
    pin_id bigint NOT NULL REFERENCES pins(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reaction text NOT NULL CHECK (reaction IN ('want', 'okay', 'pass')),
    note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 200),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (pin_id, user_id)
);

CREATE INDEX idx_pin_evaluations_user ON pin_evaluations (user_id);

-- +goose Down
DROP INDEX idx_pin_evaluations_user;
DROP TABLE pin_evaluations;
ALTER TABLE pins
    DROP COLUMN planning_updated_at,
    DROP COLUMN planning_updated_by,
    DROP COLUMN planning_category,
    DROP COLUMN bucket;
