-- name: UpsertTracePin :one
-- 자기 대입(state = pins.state)으로 이미 존재하는 행도 RETURNING된다 — pinned였다면 pinned를 유지한다.
INSERT INTO pins (board_id, place_id, state, first_viewed_by)
VALUES ($1, $2, 'trace', $3)
ON CONFLICT (board_id, place_id) DO UPDATE SET state = pins.state
RETURNING *;

-- name: GetPin :one
SELECT * FROM pins WHERE id = $1;

-- name: SetPinState :one
-- CASE의 ELSE를 생략해 trace 전환 시 pinned_by/pinned_at이 NULL이 되도록 한다.
-- sqlc.arg로 명시하지 않으면 $2/$3가 CASE 안에서만 쓰여 sqlc가 위치 기반 Column2/Column3로
-- 추론한다(파라미터 이름 소실) — 명시 캐스팅과 함께 이름을 고정한다.
UPDATE pins
SET state = sqlc.arg(state)::pin_state,
    pinned_by = CASE WHEN sqlc.arg(state)::pin_state = 'pinned' THEN sqlc.arg(pinned_by)::uuid END,
    pinned_at = CASE WHEN sqlc.arg(state)::pin_state = 'pinned' THEN now() END
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: AddFavorite :exec
INSERT INTO favorites (pin_id, user_id)
VALUES ($1, $2)
ON CONFLICT (pin_id, user_id) DO NOTHING;

-- name: RemoveFavorite :exec
DELETE FROM favorites WHERE pin_id = $1 AND user_id = $2;

-- name: CountFavorites :one
SELECT count(*) FROM favorites WHERE pin_id = $1;

-- name: IsFavoritedBy :one
SELECT EXISTS(SELECT 1 FROM favorites WHERE pin_id = $1 AND user_id = $2);

-- name: ListBoardPins :many
SELECT
    p.id,
    p.board_id,
    p.state,
    p.first_viewed_by,
    p.pinned_by,
    p.pinned_at,
    p.created_at,
    pl.external_place_id,
    pl.name,
    pl.address,
    pl.lat,
    pl.lng,
    pl.category,
    (SELECT count(*) FROM favorites f WHERE f.pin_id = p.id) AS favorite_count,
    EXISTS(SELECT 1 FROM favorites f WHERE f.pin_id = p.id AND f.user_id = $2) AS favorited_by_me
FROM pins p
JOIN places pl ON pl.id = p.place_id
WHERE p.board_id = $1
ORDER BY p.created_at;
