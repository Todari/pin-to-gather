-- name: CreateUser :one
INSERT INTO users (nickname, color, token_hash)
VALUES ($1, $2, $3)
RETURNING *;

-- name: GetUserByTokenHash :one
SELECT * FROM users WHERE token_hash = $1;

-- name: GetUserByID :one
SELECT * FROM users WHERE id = $1;
