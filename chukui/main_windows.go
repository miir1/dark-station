package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"syscall"

	"github.com/jchv/go-webview2"
	"golang.org/x/sys/windows"
)

var (
	user32               = windows.NewLazySystemDLL("user32.dll")
	procGetDpiForSystem  = user32.NewProc("GetDpiForSystem")
	procGetSystemMetrics = user32.NewProc("GetSystemMetrics")
)

func msgBox(text string, icon uint32) {
	t, _ := windows.UTF16PtrFromString(text)
	c, _ := windows.UTF16PtrFromString(appName)
	windows.MessageBox(0, t, c, icon)
}

func systemScale() float64 {
	if procGetDpiForSystem.Find() == nil {
		if dpi, _, _ := procGetDpiForSystem.Call(); dpi > 0 {
			return float64(dpi) / 96
		}
	}
	return 1
}

func screenSize() (int, int) {
	w, _, _ := procGetSystemMetrics.Call(0) // SM_CXSCREEN
	h, _, _ := procGetSystemMetrics.Call(1) // SM_CYSCREEN
	return int(w), int(h)
}

func openFolder(selectPath string) {
	cmd := exec.Command("explorer.exe")
	cmd.SysProcAttr = &syscall.SysProcAttr{CmdLine: `explorer.exe /select,"` + selectPath + `"`}
	_ = cmd.Start()
}

func openURL(url string) {
	verb, _ := windows.UTF16PtrFromString("open")
	u, _ := windows.UTF16PtrFromString(url)
	_ = windows.ShellExecute(0, verb, u, nil, nil, windows.SW_SHOWNORMAL)
}

func main() {
	// 같은 데이터 파일을 두 창이 동시에 고치지 않도록 한 번만 실행
	name, _ := windows.UTF16PtrFromString(`Local\ChukuiJeongsangi`)
	if _, err := windows.CreateMutex(nil, false, name); err == windows.ERROR_ALREADY_EXISTS {
		msgBox("축의금 정산기가 이미 실행 중입니다.\n작업 표시줄에서 열린 창을 확인해 주세요.", windows.MB_ICONINFORMATION)
		return
	}

	exe, _ := os.Executable()
	a := newApp(chooseDir(filepath.Dir(exe)))
	a.openFolder = openFolder
	url, err := a.start()
	if err != nil {
		msgBox("시작할 수 없습니다: "+err.Error(), windows.MB_ICONERROR)
		return
	}

	scale := systemScale()
	sw, sh := screenSize()
	w, h := int(860*scale), int(900*scale)
	if w > sw-40 {
		w = sw - 40
	}
	if h > sh-80 {
		h = sh - 80
	}

	local := os.Getenv("LOCALAPPDATA")
	if local == "" {
		local = os.TempDir()
	}
	wv := webview2.NewWithOptions(webview2.WebViewOptions{
		DataPath:  filepath.Join(local, "ChukuiJeongsangi", "WebView2"),
		AutoFocus: true,
		WindowOptions: webview2.WindowOptions{
			Title:  appName,
			Width:  uint(w),
			Height: uint(h),
			IconId: 1,
			Center: true,
		},
	})
	if wv == nil {
		// WebView2 런타임이 없는 PC: 기본 브라우저로 열기
		openURL(url)
		a.waitBrowserClosed()
		return
	}
	defer wv.Destroy()
	wv.Navigate(url)
	wv.Run()
}
