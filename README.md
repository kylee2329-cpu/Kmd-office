# KMD 사무실 · 디지털 액자 (iPad mini 2 / iOS 12.5.7)

A1490 iPad mini 2의 Safari(ES5, iOS 12.5.7)에서 상시 액자로 돌아가도록 만든 단일 페이지 앱입니다.
별도 빌드·설치 없이 정적 파일만 올리면 동작합니다.

---

## 1. 여는 방법

`index.html`을 **http(s) 주소로 열어야** 합니다. `file://`로 열면 날씨(XMLHttpRequest)와
오디오가 브라우저 보안 정책에 막힙니다.

- GitHub Pages, 사내 웹서버, NAS 등 정적 호스팅에 이 폴더를 그대로 올립니다.
- 폴더 구조와 무관하게 동작하도록 모든 경로가 상대 경로입니다.
- 로컬 확인용: `python3 -m http.server 8080` 실행 후 `http://localhost:8080/`

### 아이패드에서 상시 액자로 쓰기
1. **설정 > 디스플레이 및 밝기 > 자동 잠금 > 안 함**
2. 같은 화면에서 밝기를 40% 안팎으로
3. Safari로 페이지를 연 뒤 **공유 > 홈 화면에 추가** → 전체 화면 액자로 실행
   (`apple-mobile-web-app-capable` 메타 태그가 들어 있어 주소창 없이 뜹니다.)
4. iOS 12에는 화면 꺼짐 방지(Wake Lock) API가 없어 1번이 유일한 확실한 방법입니다.
   앱 하단 HUD의 ⓘ 버튼에도 같은 안내가 있습니다.

---

## 2. 조작

| 위치 | 동작 |
|---|---|
| 화면 아무 곳 | 하단 HUD가 4초간 나타남 |
| ❙❙ / ▶ | 장면(날씨·김·레코드) 일시정지 / 재개 |
| ♪ | 음악 켜기 / 끄기 (처음 한 번은 '음악 켜기' 버튼 터치 필요) |
| 슬라이더 | 음량 |
| 자동순환 / 비 / 눈 / 강풍 | 창밖 날씨. `자동순환`은 45초마다 비 → 눈 → 강풍 순환, 3.2초 크로스페이드 |
| 채우기 / 전체 | 배경 맞춤(cover / contain). 4:3 화면에서는 둘이 같습니다 |
| ⓘ | 아이패드 상시 표시 팁 |

첫 화면의 `🔊 음악 켜기`는 iOS의 첫 터치 제약(제스처 없이는 재생 불가)을 푸는 버튼입니다.
한 번 누르면 이후에는 HUD의 ♪로 켜고 끕니다. 설정(음량·맞춤·음악 여부·날씨 모드)은
localStorage에 남습니다.

---

## 3. 파일 구조

```
index.html                  화면 골격
css/style.css               위젯·HUD 스타일 (iOS 12: flex gap/aspect-ratio 미사용)
js/scene.js                 캔버스 장면 — 창밖 날씨(마스크), 머그 김, LP 회전
js/music.js                 10곡 재생기 (페이드 전환, 곡 제목 토스트)
js/app.js                   시계·날짜·광교 날씨(XHR)·HUD·화면 맞춤
assets/office.jpg           배경 1448×1086 JPEG (406KB)
assets/window-mask.png      창유리 알파 마스크 1448×1086 RGBA (15KB)
assets/audio/01~10 *.mp3    배경 음악 10곡 (퍼블릭 도메인/CC, 약 53MB)
assets/audio/CREDITS.md     음원 출처·라이선스 표 (원본 저장소와 동일)
```

### 레이어 순서
`office.jpg` → `#weather`(창유리 마스크 안쪽만) → `#fx`(김·레코드) → 시계 위젯 → HUD

### 창밖 날씨 마스크
`assets/window-mask.png`는 `office.jpg`와 **같은 1448×1086 좌표**의 알파 채널입니다.
창틀·빔·책상·턴테이블·노트북·SEPTI 3종·포츄아 캡슐·머그는 알파 0으로 비어 있고,
유리면만 255입니다. `scene.js`가 이 마스크를 캔버스 해상도로 한 번 축소해 두고
매 프레임 `globalCompositeOperation='destination-in'`으로 적용하므로 바깥 가구에는
비·눈이 닿지 않습니다.

### 배경을 바꾸려면
`office.jpg`와 `window-mask.png`를 함께 교체해야 합니다. 마스크는 배경과 픽셀 단위로
맞아야 하므로, 새 배경의 창 위치를 재서 같은 크기의 RGBA PNG를 다시 만들어야 합니다.
`js/scene.js` 상단의 `PANE`(창 영역), `MUG`(김 발생점), `LP`/`LP_LABEL`(레코드 중심)도
새 배경에 맞춰 조정하세요.

---

## 4. 구현 메모

- **ES5 고정**: `var`/`function`/전통 `for`만 사용. 화살표 함수·템플릿 문자열·`let/const`·
  `class`·`async/await`·`fetch`·`?.`·`??`·`Array.from`·`.includes` 등 미사용.
  날씨는 `XMLHttpRequest`로 받습니다.
- **CSS**: `aspect-ratio`, flex `gap`, `backdrop-filter`, `clamp()` 미사용.
  `-webkit-` 접두어와 flex 마진으로 배치.
- **성능**: 날씨 캔버스는 창 영역(996×700 아트 좌표)만, 백버퍼는 1배속 기준으로 잡고
  프레임을 약 30fps로 제한합니다. 레코드는 미리 그린 광택·라벨 레이어를 타원으로 눌러
  회전시키는 방식(약 18°/초)이라 매 프레임 비용이 거의 없습니다.
- **날씨 API**: Open-Meteo `current_weather` + `daily.temperature_2m_max/min`,
  좌표는 수원 광교(37.2911, 127.0462), 10분마다 갱신. 첫 요청이 실패하면
  `current_weather`만 요청하는 기본 URL로 한 번 더 시도하고, 그래도 안 되면 60초 뒤 재시도합니다.
- **음악**: 곡 끝 3초 전부터 볼륨을 줄여 다음 곡으로 넘어갑니다. iOS에서 `volume` 조절이
  막히는 경우엔 즉시 전환으로 동작합니다(곡 자체에 3.5초 페이드아웃이 들어 있음).

---

## 5. 음원

10곡 모두 실제 연주 녹음이며 퍼블릭 도메인 또는 CC 라이선스입니다.
곡·연주자·원본 링크·라이선스는 `assets/audio/CREDITS.md` 참고.
