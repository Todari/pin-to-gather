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
    pinned_at = CASE WHEN sqlc.arg(state)::pin_state = 'pinned' THEN now() END,
    scheduled_date = CASE WHEN sqlc.arg(state)::pin_state = 'pinned' THEN scheduled_date END,
    completed_at = CASE WHEN sqlc.arg(state)::pin_state = 'pinned' THEN completed_at END
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: SetPinPlanning :one
UPDATE pins
SET bucket = CASE
        WHEN sqlc.arg(set_bucket)::boolean THEN sqlc.arg(bucket)
        ELSE bucket
    END,
    planning_category = CASE
        WHEN sqlc.arg(set_planning_category)::boolean THEN sqlc.arg(planning_category)
        ELSE planning_category
    END,
    visit_order = CASE
        WHEN sqlc.arg(set_visit_order)::boolean THEN sqlc.arg(visit_order)::integer
        ELSE visit_order
    END,
    scheduled_date = CASE
        WHEN sqlc.arg(set_scheduled_date)::boolean THEN sqlc.narg(scheduled_date)::date
        ELSE scheduled_date
    END,
    completed_at = CASE
        WHEN sqlc.arg(set_completed)::boolean AND sqlc.arg(completed)::boolean THEN now()
        WHEN sqlc.arg(set_completed)::boolean THEN NULL
        WHEN sqlc.arg(set_scheduled_date)::boolean
             AND scheduled_date IS DISTINCT FROM sqlc.narg(scheduled_date)::date THEN NULL
        ELSE completed_at
    END,
    planning_updated_by = sqlc.arg(planning_updated_by)::uuid,
    planning_updated_at = now()
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: GetNextVisitOrder :one
SELECT COALESCE(MAX(visit_order), 0)::integer + 1
FROM pins
WHERE board_id = sqlc.arg(board_id)
  AND state = 'pinned'
  AND bucket = 'selected'
  AND scheduled_date IS NOT DISTINCT FROM sqlc.narg(scheduled_date)::date;

-- name: UpsertPinEvaluation :one
INSERT INTO pin_evaluations (pin_id, user_id, reaction, note)
VALUES ($1, $2, $3, $4)
ON CONFLICT (pin_id, user_id) DO UPDATE
SET reaction = EXCLUDED.reaction,
    note = EXCLUDED.note,
    updated_at = now()
RETURNING *;

-- name: DeletePinEvaluation :exec
DELETE FROM pin_evaluations WHERE pin_id = $1 AND user_id = $2;

-- name: ListPinEvaluations :many
SELECT
    e.pin_id,
    e.user_id,
    u.nickname,
    u.color,
    e.reaction,
    e.note,
    e.updated_at
FROM pin_evaluations e
JOIN users u ON u.id = e.user_id
WHERE e.pin_id = $1
ORDER BY e.updated_at, e.user_id;

-- name: ListBoardPinEvaluations :many
SELECT
    e.pin_id,
    e.user_id,
    u.nickname,
    u.color,
    e.reaction,
    e.note,
    e.updated_at
FROM pin_evaluations e
JOIN users u ON u.id = e.user_id
JOIN pins p ON p.id = e.pin_id
WHERE p.board_id = $1
ORDER BY e.pin_id, e.updated_at, e.user_id;

-- name: ListBoardPinSavers :many
SELECT
    p.id AS pin_id,
    u.id AS user_id,
    u.nickname,
    u.color
FROM pins p
JOIN users u ON u.id = p.pinned_by
WHERE p.board_id = $1 AND p.state = 'pinned'
ORDER BY p.id;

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
    p.bucket,
    p.planning_category,
    p.planning_updated_by,
    p.planning_updated_at,
    p.visit_order,
    p.scheduled_date,
    p.completed_at,
    p.created_at,
    pl.external_place_id,
    pl.name,
    pl.address,
    pl.lat,
    pl.lng,
    pl.category,
    pl.description,
    pl.naver_url,
    (SELECT count(*) FROM favorites f WHERE f.pin_id = p.id) AS favorite_count,
    EXISTS(SELECT 1 FROM favorites f WHERE f.pin_id = p.id AND f.user_id = $2) AS favorited_by_me
FROM pins p
JOIN places pl ON pl.id = p.place_id
WHERE p.board_id = $1
ORDER BY p.created_at;
