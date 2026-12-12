# 축의금 정산기

인터넷 없이 쓰는 축의금 정산기. 항목: 성명 · 소속 · 식권수 · 금액 (순번 자동).
식권 합계 · 금액 합계 · 소속별 합계, 엑셀(CSV) 저장, 인쇄, 백업/복원.

| 형태 | 파일 | 기록 저장 위치 |
|---|---|---|
| 브라우저 | `index.html` | 그 브라우저(localStorage) |
| Windows | `축의금정산기.exe` | exe 옆 `축의금_데이터.json` (+ 실행 때마다 `자동백업/`) |
| 안드로이드 | `축의금정산기.apk` | 앱 내부 저장소, 내보내기는 `다운로드/축의금정산기/` |

## 빌드

Windows exe (Go, WebView2 창 · 런타임이 없으면 기본 브라우저로 열림):

    GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -H windowsgui" -o dist/축의금정산기.exe .

아이콘·매니페스트를 바꿨다면 먼저 `go-winres make --in winres/winres.json --arch amd64`.

안드로이드 APK (Android SDK 없이, Maven Central의 dalvik-dx 16.0.1 · apksig 2.3.0 + JDK):

    keytool -genkeypair -keystore chukui.p12 -storetype PKCS12 -alias chukui -keyalg RSA -keysize 2048 -validity 20000 -dname "CN=Chukui"
    python3 android/build_apk.py --dx dalvik-dx-16.0.1.jar --apksig apksig-2.3.0.jar \
        --keystore chukui.p12 --storepass <비밀번호> --out dist/축의금정산기.apk

APK를 업데이트하려면 같은 키로 서명해야 합니다. 키가 다르면 기존 앱을 지우고 다시 설치해야 하므로 먼저 백업하세요.
