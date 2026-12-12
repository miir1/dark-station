package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	_ "embed"
)

//go:embed index.html
var pageHTML string

const (
	appName      = "축의금 정산기"
	dataFileName = "축의금_데이터.json"
	backupDir    = "자동백업"
	keepBackups  = 30
	emptyData    = `{"title":"축의금 정산","rows":[]}`
)

type app struct {
	dir      string // 데이터·내보내기 파일이 놓이는 폴더
	dataPath string
	token    string

	mu       sync.Mutex
	lastPing atomic.Int64 // unix nano
	byeAt    atomic.Int64

	openFolder func(selectPath string) // OS별 탐색기 열기
}

// chooseDir: exe 옆 폴더에 쓸 수 있으면 거기, 아니면 문서 폴더.
func chooseDir(exeDir string) string {
	if canWrite(exeDir) {
		return exeDir
	}
	home, _ := os.UserHomeDir()
	alt := filepath.Join(home, "Documents", "축의금정산기")
	_ = os.MkdirAll(alt, 0o755)
	return alt
}

func canWrite(dir string) bool {
	f, err := os.CreateTemp(dir, ".chukui-write-test-*")
	if err != nil {
		return false
	}
	name := f.Name()
	f.Close()
	os.Remove(name)
	return true
}

func newApp(dir string) *app {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	a := &app{dir: dir, dataPath: filepath.Join(dir, dataFileName), token: hex.EncodeToString(b)}
	a.lastPing.Store(time.Now().UnixNano())
	a.startupBackup()
	return a
}

// 실행할 때마다 기존 데이터 파일을 자동백업 폴더에 복사(최근 30개 유지).
func (a *app) startupBackup() {
	b, err := os.ReadFile(a.dataPath)
	if err != nil || !json.Valid(b) {
		return
	}
	bdir := filepath.Join(a.dir, backupDir)
	if os.MkdirAll(bdir, 0o755) != nil {
		return
	}
	name := "축의금_데이터_" + time.Now().Format("2006-01-02_150405") + ".json"
	_ = os.WriteFile(filepath.Join(bdir, name), b, 0o644)
	entries, _ := filepath.Glob(filepath.Join(bdir, "축의금_데이터_*.json"))
	sort.Strings(entries)
	for len(entries) > keepBackups {
		os.Remove(entries[0])
		entries = entries[1:]
	}
}

func (a *app) load() []byte {
	if b, err := os.ReadFile(a.dataPath); err == nil {
		b = []byte(strings.TrimPrefix(string(b), "\uFEFF"))
		if json.Valid(b) {
			return b
		}
		// 깨진 파일은 지우지 않고 옆에 보관
		_ = os.Rename(a.dataPath, a.dataPath+".손상됨_"+time.Now().Format("20060102150405"))
	}
	return []byte(emptyData)
}

func writeAtomic(path string, data []byte) error {
	tmp := path + ".tmp"
	f, err := os.Create(tmp)
	if err != nil {
		return err
	}
	if _, err = f.Write(data); err == nil {
		err = f.Sync()
	}
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, path)
}

func sanitizeName(name string) string {
	name = filepath.Base(strings.ReplaceAll(name, "\\", "/"))
	name = strings.Map(func(r rune) rune {
		if r < 32 || strings.ContainsRune(`<>:"/\|?*`, r) {
			return -1
		}
		return r
	}, name)
	name = strings.TrimSpace(strings.Trim(name, "."))
	ext := strings.ToLower(filepath.Ext(name))
	if ext != ".csv" && ext != ".json" {
		name += ".txt"
	}
	if name == "" || strings.HasPrefix(name, ".") {
		name = "내보내기" + name
	}
	return name
}

func uniquePath(dir, name string) string {
	p := filepath.Join(dir, name)
	ext := filepath.Ext(name)
	base := strings.TrimSuffix(name, ext)
	for i := 2; ; i++ {
		if _, err := os.Stat(p); errors.Is(err, os.ErrNotExist) {
			return p
		}
		p = filepath.Join(dir, fmt.Sprintf("%s (%d)%s", base, i, ext))
	}
}

func (a *app) handler() http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		a.mu.Lock()
		data := a.load()
		a.mu.Unlock()
		inject, _ := json.Marshal(map[string]any{
			"token":    a.token,
			"data":     json.RawMessage(data),
			"dataPath": a.dataPath,
		})
		html := strings.Replace(pageHTML, "/*__APP__*/", "window.__APP__="+string(inject)+";", 1)
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		io.WriteString(w, html)
	})

	api := func(path string, fn func(body []byte) (any, error)) {
		mux.HandleFunc(path, func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodPost || r.Header.Get("X-Token") != a.token {
				http.Error(w, "forbidden", http.StatusForbidden)
				return
			}
			body, err := io.ReadAll(io.LimitReader(r.Body, 50<<20))
			if err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			a.lastPing.Store(time.Now().UnixNano())
			res, err := fn(body)
			if err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			if res == nil {
				res = map[string]bool{"ok": true}
			}
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(res)
		})
	}

	api("/api/data", func(body []byte) (any, error) {
		var probe struct {
			Rows []json.RawMessage `json:"rows"`
		}
		if err := json.Unmarshal(body, &probe); err != nil || probe.Rows == nil {
			return nil, errors.New("잘못된 데이터")
		}
		a.mu.Lock()
		defer a.mu.Unlock()
		return nil, writeAtomic(a.dataPath, body)
	})

	api("/api/export", func(body []byte) (any, error) {
		var req struct{ Name, Content string }
		if err := json.Unmarshal(body, &req); err != nil {
			return nil, err
		}
		p := uniquePath(a.dir, sanitizeName(req.Name))
		if err := os.WriteFile(p, []byte(req.Content), 0o644); err != nil {
			return nil, err
		}
		if a.openFolder != nil {
			a.openFolder(p)
		}
		return map[string]string{"path": p}, nil
	})

	api("/api/open-folder", func([]byte) (any, error) {
		if a.openFolder != nil {
			a.openFolder(a.dataPath)
		}
		return nil, nil
	})

	api("/api/ping", func([]byte) (any, error) { return nil, nil })

	// 브라우저 모드에서 탭을 닫을 때(sendBeacon은 헤더를 못 붙여 토큰을 쿼리로)
	mux.HandleFunc("/api/bye", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("t") == a.token {
			a.byeAt.Store(time.Now().UnixNano())
		}
		w.WriteHeader(http.StatusNoContent)
	})
	return mux
}

// start: 127.0.0.1 임의 포트에서 서버 시작, 주소 반환.
func (a *app) start() (string, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return "", err
	}
	go http.Serve(ln, a.handler())
	return "http://" + ln.Addr().String() + "/", nil
}

// waitBrowserClosed: 브라우저 모드에서 탭이 닫히면(신호 없음) 반환.
func (a *app) waitBrowserClosed() {
	for {
		time.Sleep(3 * time.Second)
		now := time.Now().UnixNano()
		last := a.lastPing.Load()
		if bye := a.byeAt.Load(); bye > last && now-bye > int64(10*time.Second) {
			return
		}
		// 백그라운드 탭은 타이머가 1분 단위로 늦춰질 수 있어 넉넉히
		if now-last > int64(4*time.Minute) {
			return
		}
	}
}
