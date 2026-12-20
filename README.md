# 카드추천 앱 (Capacitor)

결제처와 금액을 넣으면 내 카드 중 혜택이 가장 큰 카드를 추천하는 앱입니다. 하나의 웹 코드(`www/`)를 Capacitor로 감싸 안드로이드·아이폰 앱으로 만듭니다.

## 폴더 구성

| 경로 | 내용 |
|---|---|
| `www/index.html`, `app.js`, `app.css` | 앱 화면 (추천 · 내 카드 · 기록 · 설정) |
| `www/engine.js` | 혜택 계산 엔진 (화면과 분리, 테스트 가능) |
| `www/data/catalog.json` | 카드·가맹점 데이터 (앱에 기본 포함) |
| `presets/my-preset.json` | 내 카드 8장·가맹점·설정 백업 코드 |
| `test/engine.test.js` | 계산 엔진 테스트 (`npm test`) |
| `store/` | 개인정보 처리방침 페이지, 스토어 등록 문구 초안 |
| `DATA-GUIDE.md` | 카드 데이터 작성·갱신 방법 |

## 1. 준비물

- **Node.js 24 이상** (Capacitor 9 요구사항)
- 안드로이드: **Android Studio** 최신판
- 아이폰: **맥 + Xcode** 최신판, CocoaPods 또는 Swift Package Manager
  - 맥이 없으면 Codemagic, Ionic Appflow 같은 클라우드 빌드 서비스를 쓸 수 있어요.
- 개발 환경 상세: https://capacitorjs.com/docs/getting-started/environment-setup

## 2. 설치와 실행

```bash
npm install
npm test                 # 계산 엔진 테스트
npx cap add android      # 안드로이드 프로젝트 생성 (처음 한 번)
npx cap add ios          # 아이폰 프로젝트 생성 (맥에서, 처음 한 번)
npx cap sync             # www/ 변경 내용을 앱 프로젝트에 반영
npx cap open android     # Android Studio에서 열기 → ▶ 실행
npx cap open ios         # Xcode에서 열기 → ▶ 실행
```

브라우저로 먼저 확인하려면 `npm run serve` 후 http://localhost:8080 을 여세요.

`www/` 파일을 고친 뒤에는 항상 `npx cap sync`를 다시 실행해야 앱에 반영됩니다.

## 3. 처음 실행 후 내 카드 불러오기

1. 앱에서 **설정 → 백업 복원**을 누릅니다.
2. `presets/my-preset.json` 내용을 통째로 복사해 붙여넣고 **복원**을 누릅니다.
3. 토스·케이뱅크·카카오·더나은·해피노리·국민행복·RPM·VITA 8장, 탕정열린이비인후과·온빛약국, 아산페이·온누리 설정이 들어옵니다.

## 4. 카드 정보 최신화 (운영자)

앱의 **설정 → 카드 정보 최신화**는 `catalog.json`을 인터넷에서 다시 내려받습니다. 기본 주소는 지금 쓰고 계신 GitHub Pages입니다.

```
https://winy36g-rgb.github.io/cardpick/data/catalog.json
```

1. GitHub `cardpick` 저장소에 `data` 폴더를 만들고 `www/data/catalog.json`을 올립니다. (Add file → Upload files에서 파일 이름 앞에 `data/`를 붙이면 폴더가 생겨요.)
2. 카드 혜택이 바뀌면 `catalog.json`을 고치고 **`version` 값을 올린 뒤** 다시 올립니다. 예: `2026.12.19-1` → `2027.01.05-1`
3. 사용자가 앱에서 버튼을 누르면 새 데이터로 바뀝니다. 앱을 스토어에 다시 올릴 필요가 없어요.

`store/privacy.html`도 같은 저장소 맨 위에 `privacy.html`로 올리면 스토어에 적을 개인정보 처리방침 주소가 생깁니다.

## 5. 스토어 출시 순서

### 구글 플레이
1. Google Play Console 개발자 계정 등록 (1회 25달러, 본인 인증)
2. Android Studio → **Build → Generate Signed App Bundle** 로 `.aab` 생성
   - 서명 키(keystore)는 잃어버리면 업데이트를 못 하니 꼭 백업하세요.
3. Play Console에서 앱 만들기 → 스토어 등록정보(`store/listing.md` 참고) → 개인정보 처리방침 URL → 데이터 보안 설문(수집 데이터 없음) → 콘텐츠 등급
4. 개인 계정은 정식 출시 전에 비공개 테스트 기간을 요구할 수 있어요. 등록할 때 현재 정책을 확인하세요.

### 애플 앱스토어
1. Apple Developer Program 가입 (연 99달러)
2. Xcode → Signing & Capabilities에서 팀 선택, Bundle ID는 `capacitor.config.json`의 `appId`와 같게
3. **Product → Archive** → App Store Connect 업로드
4. App Store Connect에서 스크린샷, 설명, 개인정보 처리방침 URL, 앱 개인정보(수집 안 함) 입력 → 심사 제출

## 6. 출시 전 꼭 확인할 것

- **카드 데이터 검증**: `catalog.json`에서 `"verify": true`인 카드·혜택은 공식 상품설명서와 대조해 한도를 채워 주세요. (DATA-GUIDE.md 참고)
- **법률 검토**: 카드 신청 링크로 수수료를 받는 구조가 되면 금융소비자보호법상 판매대리·중개업 등록 문제가 생길 수 있어요. 정보 제공만 하는 지금 구조를 유지하고, 출시 전에 변호사 검토를 권합니다.
- **appId 변경**: `io.github.winy36g.cardpick`은 예시입니다. 출시 후에는 바꿀 수 없으니 원하는 이름으로 정하세요.
- **저장소**: 사용자 데이터는 웹뷰 저장소(localStorage)에 저장됩니다. 더 안전하게 하려면 `@capacitor/preferences` 플러그인으로 바꿀 수 있어요.
