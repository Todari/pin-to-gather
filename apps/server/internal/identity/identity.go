package identity

import "math/rand/v2"

var adjectives = []string{
	"명랑한", "느긋한", "재빠른", "수줍은", "용감한",
	"엉뚱한", "차분한", "씩씩한", "다정한", "호기심많은",
}

var animals = []string{
	"수달", "고슴도치", "펭귄", "사막여우", "알파카",
	"쿼카", "판다", "돌고래", "너구리", "고래",
}

var colors = []string{
	"#E8537A", "#F2994A", "#F2C94C", "#27AE60", "#2D9CDB",
	"#5A67D8", "#9B51E0", "#EB5757", "#219653", "#56CCF2",
}

func Random() (nickname string, color string) {
	nickname = adjectives[rand.IntN(len(adjectives))] + " " + animals[rand.IntN(len(animals))]
	color = colors[rand.IntN(len(colors))]
	return nickname, color
}
