-- name: UpsertPlace :one
INSERT INTO places (external_place_id, name, address, lat, lng, category, description, naver_url)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
ON CONFLICT (external_place_id) DO UPDATE SET
    name = EXCLUDED.name,
    address = EXCLUDED.address,
    lat = EXCLUDED.lat,
    lng = EXCLUDED.lng,
    category = EXCLUDED.category,
    description = COALESCE(NULLIF(EXCLUDED.description, ''), places.description),
    naver_url = COALESCE(NULLIF(EXCLUDED.naver_url, ''), places.naver_url),
    fetched_at = now()
RETURNING *;

-- name: GetPlaceByExternalID :one
SELECT * FROM places WHERE external_place_id = $1;

-- name: GetPlaceByID :one
SELECT * FROM places WHERE id = $1;
