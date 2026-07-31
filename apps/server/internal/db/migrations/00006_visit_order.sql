-- +goose Up
ALTER TABLE pins
    ADD COLUMN visit_order integer NOT NULL DEFAULT 0
        CHECK (visit_order BETWEEN 0 AND 100);

WITH selected AS (
    SELECT id, row_number() OVER (PARTITION BY board_id ORDER BY created_at, id)::integer AS position
    FROM pins
    WHERE state = 'pinned' AND bucket = 'selected'
)
UPDATE pins
SET visit_order = selected.position
FROM selected
WHERE pins.id = selected.id;

-- +goose Down
ALTER TABLE pins DROP COLUMN visit_order;
