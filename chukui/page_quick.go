//go:build quick

package main

import _ "embed"

//go:embed quick.html
var pageHTML string

const (
	appName   = "축의금 빠른집계"
	dataStem  = "빠른집계_데이터"
	mutexName = "ChukuiQuickCount"
	emptyData = `{"rows":[]}`
)
