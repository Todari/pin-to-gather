-- +goose Up
ALTER TABLE places RENAME COLUMN google_place_id TO external_place_id;

-- +goose Down
ALTER TABLE places RENAME COLUMN external_place_id TO google_place_id;
