-- name: CreateBoard :one
INSERT INTO boards (title) VALUES ($1) RETURNING *;

-- name: GetBoard :one
SELECT * FROM boards WHERE id = $1;

-- name: UpsertBoardMember :exec
INSERT INTO board_members (board_id, user_id)
VALUES ($1, $2)
ON CONFLICT (board_id, user_id) DO UPDATE SET last_seen_at = now();

-- name: ListBoardMembers :many
SELECT u.id, u.nickname, u.color, m.joined_at, m.last_seen_at
FROM board_members m
JOIN users u ON u.id = m.user_id
WHERE m.board_id = $1
ORDER BY m.joined_at;

-- name: IsBoardMember :one
SELECT EXISTS(
  SELECT 1 FROM board_members WHERE board_id = $1 AND user_id = $2
);
