//go:build !windows

package main

import (
	"fmt"
	"os"
	"path/filepath"
)

// Windows 외 환경(개발·테스트용): 서버만 띄우고 주소를 출력한다.
func main() {
	dir := os.Getenv("CHUKUI_DIR")
	if dir == "" {
		exe, _ := os.Executable()
		dir = filepath.Dir(exe)
	}
	a := newApp(chooseDir(dir))
	url, err := a.start()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Println(url)
	a.waitBrowserClosed()
}
