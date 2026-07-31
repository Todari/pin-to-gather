-- +goose Up
ALTER TABLE boards
    ADD COLUMN start_date date,
    ADD COLUMN end_date date,
    ADD CONSTRAINT boards_trip_dates_together
        CHECK ((start_date IS NULL) = (end_date IS NULL)),
    ADD CONSTRAINT boards_trip_date_range
        CHECK (start_date IS NULL OR (end_date >= start_date AND end_date - start_date <= 30));

ALTER TABLE pins
    ADD COLUMN scheduled_date date,
    ADD COLUMN completed_at timestamptz;

CREATE INDEX idx_pins_board_schedule
    ON pins (board_id, scheduled_date, visit_order)
    WHERE state = 'pinned' AND bucket = 'selected';

-- +goose Down
DROP INDEX idx_pins_board_schedule;

ALTER TABLE pins
    DROP COLUMN completed_at,
    DROP COLUMN scheduled_date;

ALTER TABLE boards
    DROP CONSTRAINT boards_trip_date_range,
    DROP CONSTRAINT boards_trip_dates_together,
    DROP COLUMN end_date,
    DROP COLUMN start_date;
