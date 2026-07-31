-- +goose Up
ALTER TABLE places
    ADD COLUMN description text NOT NULL DEFAULT '',
    ADD COLUMN naver_url text NOT NULL DEFAULT '';

-- +goose Down
ALTER TABLE places
    DROP COLUMN naver_url,
    DROP COLUMN description;
