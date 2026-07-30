package ws

import (
	"encoding/json"
	"log"
	"sync"
	"time"

	"github.com/Todari/pin-to-gather/apps/server/protocol"
)

// Hub는 보드 하나의 room. run goroutine이 clients/presence/conns/idleTimer를 단독 소유한다.
// 외부에서는 Register/Unregister/Inbound/BroadcastEvent/Close로만 접근한다 — 뮤텍스 없음.
type Hub struct {
	BoardID string

	register   chan *Client
	unregister chan *Client
	inbound    chan inboundMsg
	events     chan []byte   // 서버발 알림(핀·검색 등) — inbound와 분리, 드롭하지 않음
	closing    chan struct{} // Close() 신호 (외부 → run)
	done       chan struct{} // run 종료 표시 (run → 외부)
	closeOnce  sync.Once

	// run goroutine 소유
	clients   map[*Client]struct{}
	presence  map[string]*protocol.PresenceEntry // userID → 최신 상태
	conns     map[string]int                     // userID → 연결 수 (멀티탭)
	idleTimer *time.Timer                        // run goroutine 전용 — register/removeClient/idle 분기에서만 접근

	idleTimeout time.Duration
	onIdle      func(boardID string)
}

type inboundMsg struct {
	from *Client
	data []byte
}

func newHub(boardID string, idleTimeout time.Duration, onIdle func(string)) *Hub {
	return &Hub{
		BoardID:     boardID,
		register:    make(chan *Client),
		unregister:  make(chan *Client),
		inbound:     make(chan inboundMsg, 256),
		events:      make(chan []byte, 64),
		closing:     make(chan struct{}),
		done:        make(chan struct{}),
		clients:     make(map[*Client]struct{}),
		presence:    make(map[string]*protocol.PresenceEntry),
		conns:       make(map[string]int),
		idleTimeout: idleTimeout,
		onIdle:      onIdle,
	}
}

// Register는 허브가 이미 종료됐으면 false를 돌려준다 (Manager가 재시도).
func (h *Hub) Register(c *Client) bool {
	select {
	case h.register <- c:
		return true
	case <-h.done:
		return false
	}
}

func (h *Hub) Unregister(c *Client) {
	select {
	case h.unregister <- c:
	case <-h.done:
	}
}

// Inbound는 가득 차면 드롭한다 — presence는 최신 상태만 의미가 있다.
func (h *Hub) Inbound(c *Client, data []byte) {
	select {
	case h.inbound <- inboundMsg{from: c, data: data}:
	default:
	}
}

// BroadcastEvent는 서버발 알림(핀·검색 등 내구성 이벤트)을 전 클라이언트에 발행한다.
// inbound와 달리 드롭하지 않는다 — 허브가 소화할 때까지 블록(종료 시 탈출).
func (h *Hub) BroadcastEvent(msg []byte) {
	select {
	case h.events <- msg:
	case <-h.done:
	}
}

func (h *Hub) Close() { h.closeOnce.Do(func() { close(h.closing) }) }

func (h *Hub) run() {
	defer close(h.done)
	h.idleTimer = time.NewTimer(h.idleTimeout)
	defer h.idleTimer.Stop()
	for {
		select {
		case c := <-h.register:
			if !h.idleTimer.Stop() {
				select {
				case <-h.idleTimer.C:
				default:
				}
			}
			h.addClient(c)
		case c := <-h.unregister:
			h.removeClient(c)
		case m := <-h.inbound:
			h.handleInbound(m)
		case msg := <-h.events:
			h.broadcast(msg)
		case <-h.idleTimer.C:
			if len(h.clients) == 0 {
				if h.onIdle != nil {
					h.onIdle(h.BoardID)
				}
				return
			}
		case <-h.closing:
			for c := range h.clients {
				h.removeClient(c)
			}
			return
		}
	}
}

func (h *Hub) addClient(c *Client) {
	h.clients[c] = struct{}{}
	h.conns[c.user.ID]++
	isFirst := h.conns[c.user.ID] == 1
	if isFirst {
		h.presence[c.user.ID] = &protocol.PresenceEntry{User: c.user}
	}
	// 조인 브로드캐스트 중 킥이 발생해도 신규 클라이언트의 첫 메시지가 항상 welcome이 되도록 먼저 보낸다.
	h.sendOrKick(c, mustMarshal(h.welcomeFor(c)))
	if isFirst {
		h.broadcastExcept(c, mustMarshal(protocol.UserJoined{
			Type: protocol.TypeUserJoined, User: c.user,
		}))
	}
}

func (h *Hub) removeClient(c *Client) {
	if _, ok := h.clients[c]; !ok {
		return
	}
	delete(h.clients, c)
	close(c.send)
	h.conns[c.user.ID]--
	if h.conns[c.user.ID] == 0 {
		delete(h.conns, c.user.ID)
		delete(h.presence, c.user.ID)
		h.broadcast(mustMarshal(protocol.UserLeft{
			Type: protocol.TypeUserLeft, UserID: c.user.ID,
		}))
	}
	if len(h.clients) == 0 {
		h.idleTimer.Reset(h.idleTimeout)
	}
}

func (h *Hub) welcomeFor(c *Client) protocol.Welcome {
	participants := make([]protocol.PresenceEntry, 0, len(h.presence))
	for id, p := range h.presence {
		if id == c.user.ID {
			continue
		}
		participants = append(participants, *p)
	}
	return protocol.Welcome{Type: protocol.TypeWelcome, Self: c.user, Participants: participants}
}

func (h *Hub) handleInbound(m inboundMsg) {
	var env protocol.Envelope
	if err := json.Unmarshal(m.data, &env); err != nil {
		return
	}
	p := h.presence[m.from.user.ID]
	if p == nil {
		return
	}
	switch env.Type {
	case protocol.TypeViewport:
		var in protocol.ViewportIn
		if json.Unmarshal(m.data, &in) != nil {
			return
		}
		p.Viewport = &protocol.ViewportState{Bounds: in.Bounds, Zoom: in.Zoom}
		h.broadcastExcept(m.from, mustMarshal(protocol.ViewportOut{
			Type: protocol.TypeViewport, UserID: m.from.user.ID,
			Bounds: in.Bounds, Zoom: in.Zoom,
		}))
	case protocol.TypeCursor:
		var in protocol.CursorIn
		if json.Unmarshal(m.data, &in) != nil {
			return
		}
		p.Cursor = &protocol.LatLng{Lat: in.Pos.Lat, Lng: in.Pos.Lng}
		h.broadcastExcept(m.from, mustMarshal(protocol.CursorOut{
			Type: protocol.TypeCursor, UserID: m.from.user.ID, Pos: in.Pos,
		}))
	}
}

func (h *Hub) broadcast(msg []byte) {
	for c := range h.clients {
		h.sendOrKick(c, msg)
	}
}

func (h *Hub) broadcastExcept(except *Client, msg []byte) {
	for c := range h.clients {
		if c.user.ID != except.user.ID { // 연결이 아니라 유저 단위 제외 (멀티탭 self-echo 방지)
			h.sendOrKick(c, msg)
		}
	}
}

// sendOrKick: 송신 버퍼가 가득 찬 클라이언트는 전체를 지연시키므로 제거한다.
func (h *Hub) sendOrKick(c *Client, msg []byte) {
	select {
	case c.send <- msg:
	default:
		h.removeClient(c)
	}
}

func mustMarshal(v any) []byte {
	b, err := json.Marshal(v)
	if err != nil {
		log.Printf("프로토콜 마샬 실패: %v", err)
		return []byte("{}")
	}
	return b
}
