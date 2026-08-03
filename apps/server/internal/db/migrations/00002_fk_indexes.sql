-- +goose Up
CREATE INDEX idx_pins_place ON pins (place_id);
CREATE INDEX idx_favorites_user ON favorites (user_id);
CREATE INDEX idx_board_members_user ON board_members (user_id);
CREATE INDEX idx_search_logs_user ON search_logs (user_id);

-- +goose Down
DROP INDEX idx_search_logs_user;
DROP INDEX idx_board_members_user;
DROP INDEX idx_favorites_user;
DROP INDEX idx_pins_place;
