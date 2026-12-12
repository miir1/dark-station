#!/usr/bin/env python3
"""축의금 정산기 안드로이드 APK 빌드 (Android SDK 없이).

필요: JDK(javac, keytool), dalvik-dx.jar, apksig.jar (Maven Central)
  python3 build_apk.py --dx dalvik-dx-16.0.1.jar --apksig apksig-2.3.0.jar \
      --keystore chukui.p12 --storepass ... --out ../dist/축의금정산기.apk

- AndroidManifest.xml(바이너리 XML)과 resources.arsc(아이콘 1개)를 직접 생성
- MainActivity.java 를 컴파일용 스텁(stubs/)에 대해 컴파일 → dx 로 classes.dex
- assets/index.html 에 상위 폴더의 index.html 을 넣고 apksig 로 v1+v2 서명
"""
import argparse
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PACKAGE = "kr.chukui.app"
ACTIVITY = "kr.chukui.MainActivity"
LABEL = "축의금 정산기"
VERSION_CODE = 1
VERSION_NAME = "1.0"
MIN_SDK = 29        # Android 10+ (MediaStore.Downloads)
TARGET_SDK = 34
ICON_ID = 0x7F010000  # @drawable/icon
ICON_PATH = "res/drawable-xxxhdpi-v4/icon.png"

ANDROID_NS = "http://schemas.android.com/apk/res/android"
ATTR = {  # android:attr 리소스 ID (framework public.xml)
    "theme": 0x01010000, "label": 0x01010001, "icon": 0x01010002, "name": 0x01010003,
    "exported": 0x01010010, "configChanges": 0x0101001F, "minSdkVersion": 0x0101020C,
    "versionCode": 0x0101021B, "versionName": 0x0101021C, "windowSoftInputMode": 0x0101022B,
    "targetSdkVersion": 0x01010270, "allowBackup": 0x01010280,
}
THEME_MATERIAL_LIGHT_NOACTIONBAR = 0x01030241

T_REF, T_STRING, T_INT_DEC, T_INT_HEX, T_BOOL = 0x01, 0x03, 0x10, 0x11, 0x12


# ---------------------------------------------------------------- 공통: 문자열 풀
def string_pool(strings):
    """UTF-16 문자열 풀 청크."""
    data = b""
    offsets = []
    for s in strings:
        offsets.append(len(data))
        u = s.encode("utf-16-le")
        n = len(u) // 2
        if n > 0x7FFF:
            data += struct.pack("<HH", 0x8000 | (n >> 16), n & 0xFFFF)
        else:
            data += struct.pack("<H", n)
        data += u + b"\x00\x00"
    while len(data) % 4:
        data += b"\x00"
    header_size = 28
    strings_start = header_size + 4 * len(strings)
    size = strings_start + len(data)
    return (struct.pack("<HHIIIIII", 0x0001, header_size, size, len(strings), 0, 0, strings_start, 0)
            + b"".join(struct.pack("<I", o) for o in offsets) + data)


# ---------------------------------------------------------------- 바이너리 XML
class Node:
    def __init__(self, tag, attrs=(), children=()):
        self.tag, self.attrs, self.children = tag, list(attrs), list(children)


def A(name, typ, value, android=True):
    """속성: (이름, 안드로이드 네임스페이스 여부, 타입, 값)"""
    return (name, android, typ, value)


def build_axml(root):
    # 리소스 ID가 있는 속성 이름을 풀 앞쪽에 (리소스 맵과 같은 순서로)
    res_names = []

    def walk(n):
        for name, android, _, _ in n.attrs:
            if android and name not in res_names:
                res_names.append(name)
        for c in n.children:
            walk(c)
    walk(root)
    res_names.sort(key=lambda x: ATTR[x])
    strings = list(res_names)

    def sid(s):
        if s not in strings:
            strings.append(s)
        return strings.index(s)

    sid("android")
    sid(ANDROID_NS)
    body = []
    NONE = 0xFFFFFFFF
    line = [1]

    def emit(n):
        attrs = []
        for name, android, typ, value in n.attrs:
            ns = sid(ANDROID_NS) if android else NONE
            nm = sid(name)
            if typ == T_STRING:
                raw = sid(value)
                data = raw
            else:
                raw = NONE
                data = (0xFFFFFFFF if value else 0) if typ == T_BOOL else value
            rid = ATTR.get(name, 0) if android else 0
            attrs.append((rid if rid else 0xFFFFFFFF, ns, nm, raw, typ, data))
        # 리소스 ID 순 정렬, ID 없는 속성은 뒤로
        attrs.sort(key=lambda a: a[0])
        ext = struct.pack("<IIHHHHHH", NONE, sid(n.tag), 20, 20, len(attrs), 0, 0, 0)
        ab = b"".join(struct.pack("<IIIHBBI", ns, nm, raw, 8, 0, typ, data & 0xFFFFFFFF)
                      for _, ns, nm, raw, typ, data in attrs)
        chunk = ext + ab
        body.append(struct.pack("<HHIII", 0x0102, 16, 16 + len(chunk), line[0], NONE) + chunk)
        line[0] += 1
        for c in n.children:
            emit(c)
        body.append(struct.pack("<HHIIIII", 0x0103, 16, 24, line[0], NONE, NONE, sid(n.tag)))
        line[0] += 1

    # 모든 문자열을 먼저 등록하기 위해 한 번 미리 실행
    emit(root)
    body.clear()
    line[0] = 1
    pre = list(strings)
    emit(root)
    assert strings == pre

    ns_start = struct.pack("<HHIIIII", 0x0100, 16, 24, 1, NONE, sid("android"), sid(ANDROID_NS))
    ns_end = struct.pack("<HHIIIII", 0x0101, 16, 24, line[0], NONE, sid("android"), sid(ANDROID_NS))
    pool = string_pool(strings)
    resmap = struct.pack("<HHI", 0x0180, 8, 8 + 4 * len(res_names)) + b"".join(struct.pack("<I", ATTR[n]) for n in res_names)
    content = pool + resmap + ns_start + b"".join(body) + ns_end
    return struct.pack("<HHI", 0x0003, 8, 8 + len(content)) + content


def manifest():
    return Node("manifest", [
        A("versionCode", T_INT_DEC, VERSION_CODE),
        A("versionName", T_STRING, VERSION_NAME),
        A("package", T_STRING, PACKAGE, android=False),
    ], [
        Node("uses-sdk", [A("minSdkVersion", T_INT_DEC, MIN_SDK), A("targetSdkVersion", T_INT_DEC, TARGET_SDK)]),
        Node("application", [
            A("theme", T_REF, THEME_MATERIAL_LIGHT_NOACTIONBAR),
            A("label", T_STRING, LABEL),
            A("icon", T_REF, ICON_ID),
            A("allowBackup", T_BOOL, True),
        ], [
            Node("activity", [
                A("name", T_STRING, ACTIVITY),
                A("exported", T_BOOL, True),
                # orientation|keyboardHidden|keyboard|screenSize|smallestScreenSize|screenLayout
                A("configChanges", T_INT_HEX, 0x80 | 0x20 | 0x10 | 0x400 | 0x800 | 0x100),
                A("windowSoftInputMode", T_INT_HEX, 0x10),  # adjustResize
            ], [
                Node("intent-filter", [], [
                    Node("action", [A("name", T_STRING, "android.intent.action.MAIN")]),
                    Node("category", [A("name", T_STRING, "android.intent.category.LAUNCHER")]),
                ]),
            ]),
        ]),
    ])


# ---------------------------------------------------------------- resources.arsc
def build_arsc():
    gpool = string_pool([ICON_PATH])
    type_pool = string_pool(["drawable"])
    key_pool = string_pool(["icon"])

    # typeSpec
    spec = struct.pack("<HHIBBHI", 0x0202, 16, 16 + 4, 1, 0, 0, 1) + struct.pack("<I", 0)

    # type (config: xxxhdpi = 640)
    config = bytearray(64)
    struct.pack_into("<I", config, 0, 64)
    struct.pack_into("<H", config, 14, 640)  # density
    header_size = 8 + 12 + 64
    entries_start = header_size + 4
    entry = struct.pack("<HHI", 8, 0, 0) + struct.pack("<HBBI", 8, 0, T_STRING, 0)
    typ_hdr = struct.pack("<HHIBBHII", 0x0201, header_size, entries_start + len(entry), 1, 0, 0, 1, entries_start)
    typ = typ_hdr + bytes(config) + struct.pack("<I", 0) + entry
    assert len(typ_hdr) + len(config) == header_size

    pkg_header_size = 288
    name = PACKAGE.encode("utf-16-le").ljust(256, b"\x00")
    type_strings_off = pkg_header_size
    key_strings_off = pkg_header_size + len(type_pool)
    pkg_body = type_pool + key_pool + spec + typ
    pkg = struct.pack("<HHII", 0x0200, pkg_header_size, pkg_header_size + len(pkg_body), 0x7F) + name + \
        struct.pack("<IIIII", type_strings_off, 1, key_strings_off, 1, 0) + pkg_body
    content = gpool + pkg
    return struct.pack("<HHII", 0x0002, 12, 12 + len(content), 1) + content


# ---------------------------------------------------------------- 빌드
def run(cmd, **kw):
    print("+", " ".join(cmd), file=sys.stderr)
    subprocess.run(cmd, check=True, **kw)


def main():
    global PACKAGE, LABEL
    ap = argparse.ArgumentParser()
    ap.add_argument("--dx", required=True)
    ap.add_argument("--apksig", required=True)
    ap.add_argument("--keystore", required=True)
    ap.add_argument("--storepass", required=True)
    ap.add_argument("--alias", default="chukui")
    ap.add_argument("--html", default=os.path.join(HERE, "..", "index.html"))
    ap.add_argument("--icon", default=os.path.join(HERE, "icon192.png"))
    ap.add_argument("--out", required=True)
    ap.add_argument("--package", default=PACKAGE, help="앱 패키지 이름 (앱마다 달라야 따로 설치됨)")
    ap.add_argument("--label", default=LABEL, help="홈 화면에 보이는 앱 이름")
    a = ap.parse_args()
    PACKAGE, LABEL = a.package, a.label

    work = tempfile.mkdtemp(prefix="chukui-apk-")
    try:
        cls = os.path.join(work, "classes")
        stubcls = os.path.join(work, "stubs")
        stubs = [os.path.join(dp, f) for dp, _, fs in os.walk(os.path.join(HERE, "stubs")) for f in fs if f.endswith(".java")]
        srcs = [os.path.join(dp, f) for dp, _, fs in os.walk(os.path.join(HERE, "src")) for f in fs if f.endswith(".java")]
        run(["javac", "-nowarn", "--release", "8", "-encoding", "UTF-8", "-d", stubcls] + stubs)
        run(["javac", "--release", "8", "-encoding", "UTF-8", "-cp", stubcls, "-d", cls] + srcs)
        dex = os.path.join(work, "classes.dex")
        run(["java", "-cp", a.dx, "com.android.dx.command.Main", "--dex", "--min-sdk-version=26", "--output=" + dex, cls])

        unsigned = os.path.join(work, "unsigned.apk")
        with zipfile.ZipFile(unsigned, "w") as z:
            def put(name, data, compress=True):
                zi = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
                zi.compress_type = zipfile.ZIP_DEFLATED if compress else zipfile.ZIP_STORED
                if not compress:
                    # 압축 안 한 항목(특히 resources.arsc)은 데이터 시작을 4바이트 경계에 맞춤 (zipalign 역할)
                    base = z.fp.tell() + 30 + len(name.encode("utf-8")) + 4
                    pad = (-base) % 4
                    zi.extra = struct.pack("<HH", 0xD935, pad) + b"\x00" * pad
                z.writestr(zi, data)
            put("AndroidManifest.xml", build_axml(manifest()))
            put("classes.dex", open(dex, "rb").read())
            put("resources.arsc", build_arsc(), compress=False)
            put(ICON_PATH, open(a.icon, "rb").read(), compress=False)
            put("assets/index.html", open(a.html, "rb").read())

        os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
        signcls = os.path.join(work, "sign")
        run(["javac", "-encoding", "UTF-8", "-cp", a.apksig, "-d", signcls, os.path.join(HERE, "tools", "Sign.java")])
        run(["java", "--add-exports", "java.base/sun.security.x509=ALL-UNNAMED", "--add-exports", "java.base/sun.security.pkcs=ALL-UNNAMED", "--add-exports", "java.base/sun.security.util=ALL-UNNAMED", "-cp", a.apksig + os.pathsep + signcls, "Sign", a.keystore, a.storepass, a.alias, unsigned, a.out])
        print("APK:", a.out)
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    main()
