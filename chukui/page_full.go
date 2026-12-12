//go:build !quick

package main

import _ "embed"

//go:embed index.html
var pageHTML string

const (
	appName   = "축의금 정산기"
	dataStem  = "축의금_데이터"
	mutexName = "ChukuiJeongsangi"
	emptyData = `{"title":"축의금 정산","rows":[]}`
)
