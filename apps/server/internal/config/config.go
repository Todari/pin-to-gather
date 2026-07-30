package config

import "os"

type Config struct {
	Port               string
	DatabaseURL        string
	CORSOrigin         string
	GooglePlacesAPIKey string
	PlacesBaseURL      string
}

func Load() Config {
	return Config{
		Port:               getenv("PORT", "8080"),
		DatabaseURL:        getenv("DATABASE_URL", "postgres://pin:pin@localhost:5436/pintogather?sslmode=disable"),
		CORSOrigin:         getenv("CORS_ORIGIN", "http://localhost:3000"),
		GooglePlacesAPIKey: getenv("GOOGLE_PLACES_API_KEY", ""),
		PlacesBaseURL:      getenv("PLACES_BASE_URL", "https://places.googleapis.com"),
	}
}

func getenv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
