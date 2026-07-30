package ws

import (
	"sync"
	"time"
)

// Manager는 보드ID → Hub 맵. 허브는 첫 접속에 만들어지고 유휴 시간이 지나면 제거된다.
type Manager struct {
	mu          sync.Mutex
	hubs        map[string]*Hub
	idleTimeout time.Duration
	stopped     bool
}

func NewManager(idleTimeout time.Duration) *Manager {
	return &Manager{hubs: make(map[string]*Hub), idleTimeout: idleTimeout}
}

func (m *Manager) get(boardID string) *Hub {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.stopped {
		return nil
	}
	if h, ok := m.hubs[boardID]; ok {
		return h
	}
	h := newHub(boardID, m.idleTimeout, m.removeIdle)
	m.hubs[boardID] = h
	go h.run()
	return h
}

func (m *Manager) removeIdle(boardID string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.hubs, boardID)
}

// Register는 유휴 종료 직전의 허브를 잡는 레이스를 재시도로 흡수한다.
// Shutdown 이후에는 nil을 돌려준다 — 호출자가 연결을 닫아야 한다.
func (m *Manager) Register(boardID string, c *Client) *Hub {
	for {
		h := m.get(boardID)
		if h == nil {
			return nil
		}
		c.hub = h
		if h.Register(c) {
			return h
		}
		// 죽은 허브였다 — 맵에서 이미 제거됐거나 곧 제거된다. 재시도.
	}
}

// Broadcast는 보드 허브가 있으면 msg를 전 클라이언트에 발행한다. 허브 없음(접속자 0)은 no-op.
func (m *Manager) Broadcast(boardID string, msg []byte) {
	m.mu.Lock()
	h, ok := m.hubs[boardID]
	m.mu.Unlock()
	if ok {
		h.BroadcastEvent(msg)
	}
}

// Shutdown은 모든 허브를 닫는다 (클라이언트 send가 닫히며 writePump가 Close 프레임 송신).
func (m *Manager) Shutdown() {
	m.mu.Lock()
	m.stopped = true
	hubs := make([]*Hub, 0, len(m.hubs))
	for _, h := range m.hubs {
		hubs = append(hubs, h)
	}
	m.hubs = make(map[string]*Hub)
	m.mu.Unlock()
	for _, h := range hubs {
		h.Close()
		<-h.done
	}
}
