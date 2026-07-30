-- name: InsertSearchLog :exec
INSERT INTO search_logs (board_id, user_id, query)
VALUES ($1, $2, $3);
