-- name: UpsertPlace :one
INSERT INTO places (external_place_id, name, address, lat, lng, category)
VALUES ($1, $2, $3, $4, $5, $6)
ON CONFLICT (external_place_id) DO UPDATE SET
    name = EXCLUDED.name,
    address = EXCLUDED.address,
    lat = EXCLUDED.lat,
    lng = EXCLUDED.lng,
    category = EXCLUDED.category,
    fetched_at = now()
RETURNING *;

-- name: GetPlaceByExternalID :one
SELECT * FROM places WHERE external_place_id = $1;

-- name: GetPlaceByID :one
SELECT * FROM places WHERE id = $1;
