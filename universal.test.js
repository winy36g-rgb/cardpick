// 범용 검증: 특정 사용자·지역 없이도 동작하는지, 데이터가 서로 맞는지, 어떤 입력에도 깨지지 않는지
// 실행: node test/universal.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const E = require('../www/engine.js');
const root = path.join(__dirname, '..');
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'www/data/catalog.json'), 'utf8'));
let n = 0; const problems = [];
const ok = (c, msg) => { n++; if (!c) problems.push(msg); };

/* 1. 코드·데이터에 특정 사용자 정보가 박혀 있지 않은지 */
for (const f of ['www/app.js', 'www/engine.js', 'www/index.html', 'www/data/catalog.json']) {
  const t = fs.readFileSync(path.join(root, f), 'utf8');
  for (const w of ['아산', '탕정', '온빛', 'winy36g-rgb.github.io/cardpick/data'].slice(0, f.endsWith('.json') ? 3 : 4)) ok(!t.includes(w), f + '에 특정 사용자 값 "' + w + '"');
}

/* 2. 카드 데이터 정합성 */
const mids = new Set(catalog.merchants.map(m => m.id));
const cats = new Set(Object.keys(catalog.categories));
ok(mids.size === catalog.merchants.length, '가맹점 id 중복');
ok(new Set(catalog.cards.map(c => c.id)).size === catalog.cards.length, '카드 id 중복');
for (const m of catalog.merchants) {
  for (const c of m.cats) ok(cats.has(c), m.id + ' 업종 ' + c + ' 없음');
  for (const k of ['local', 'onnuri']) ok(m[k] === undefined || ['likely', 'varies', 'unlikely'].includes(m[k]), m.id + ' ' + k + ' 값이 힌트가 아님 (데이터에 확정값 금지)');
}
const benefitsOf = c => (c.benefits || []).concat(...(c.optionGroups || []).map(g => [].concat(...g.options.map(o => o.benefits))));
for (const c of catalog.cards) {
  const T = (c.tiers || [0]).length;
  ok(c.tiers && c.tiers[0] === 0, c.id + ' tiers는 0부터');
  ok(c.source && c.source.url, c.id + ' 출처 없음');
  for (const [gid, g] of Object.entries(c.groups || {})) if (Array.isArray(g.cap)) ok(g.cap.length === T, c.id + ' 그룹 ' + gid + ' 한도 배열 길이');
  for (const g of c.optionGroups || []) ok(new Set(g.options.map(o => o.id)).size === g.options.length, c.id + ' 옵션 id 중복');
  for (const b of benefitsOf(c)) {
    const where = c.id + ':' + b.id;
    for (const id of (b.match.merchants || [])) ok(mids.has(id), where + ' 가맹점 ' + id + ' 없음');
    for (const x of (b.match.cats || []).concat(b.match.exceptCats || [])) ok(cats.has(x), where + ' 업종 ' + x + ' 없음');
    for (const k of ['cap', 'value', 'amountCap', 'monthCount']) if (Array.isArray(b[k])) ok(b[k].length === T, where + ' ' + k + ' 배열 길이(' + b[k].length + '≠' + T + ')');
    if (b.tierMin) ok(b.tierMin < T, where + ' tierMin 범위');
    if (b.group) ok((c.groups || {})[b.group], where + ' 그룹 ' + b.group + ' 정의 없음');
    if (b.kind === 'rate') ok([].concat(b.value).every(v => v >= 0 && v <= 1), where + ' 율 범위');
    if (b.kind === 'step') ok(b.steps.every((s, i) => i === 0 || s[0] > b.steps[i - 1][0]), where + ' 단계 순서');
    ok(['rate', 'fixed', 'step', 'perLiter', 'voucher'].includes(b.kind), where + ' kind');
  }
}

/* 3. 전수 계산: 모든 카드 × 모든 옵션 × 모든 가맹점 × 금액·채널·결제수단·시각 */
const amounts = [0, 500, 3000, 9999, 10000, 55555, 1000000];
const dates = [new Date('2026-12-16T12:00:00'), new Date('2026-12-19T23:30:00'), new Date('2027-02-01T08:00:00')];
const vias = ['card', 'kbpay', 'naverpay', 'nhpay'];
const merchants = catalog.merchants.concat([null]);
let evals = 0, bad = 0;
for (const c of catalog.cards) {
  const combos = [{}];
  for (const g of c.optionGroups || []) { const next = []; for (const base of combos) for (const o of g.options) next.push(Object.assign({}, base, { [g.id]: o.id })); combos.splice(0, combos.length, ...next); }
  for (const opts of combos) for (let tier = 0; tier < (c.tiers || [0]).length; tier++) {
    const inst = { uid: 'x', cardId: c.id, tier, opts };
    for (const m of merchants) for (const amount of amounts) for (const ch of ['on', 'off']) for (const via of vias) for (const date of dates) {
      evals++;
      try {
        const r = E.evalCard(c, inst, m, { amount, ch, via, date, fuelPrice: 1700, lpgPrice: 1100 }, []);
        const fine = r.voucher || (Number.isFinite(r.v) && r.v >= 0 && r.v <= amount + 1e-6);
        if (!fine) { bad++; if (bad < 5) problems.push('계산 이상 ' + c.id + ' ' + (m && m.id) + ' ' + amount + ' → ' + r.v); }
      } catch (e) { bad++; if (bad < 5) problems.push('예외 ' + c.id + ' ' + (m && m.id) + ': ' + e.message); }
    }
  }
}
ok(bad === 0, '전수 계산 오류 ' + bad + '건');

/* 4. 처음 설치한 사용자 (카드·지역 설정 없음) */
const fresh = { owned: [], customCards: [], userMerchants: [], merchantFlags: {}, ledger: [], settings: { tax: { on: true, rate: 0.165, over25: true, limitLeft: true, u7k: true }, kpass: '', kpassRate: 0.2, local: { enabled: false, name: '지역사랑상품권', rate: 0.1 }, onnuri: { enabled: true, name: '온누리상품권', rate: 0.1, marketRate: 0.1 } } };
const ctx = (amount, ch, extra) => Object.assign({ amount, ch, via: 'card', date: new Date('2026-12-16T12:00:00'), fuelPrice: 1700, lpgPrice: 1100 }, extra);
let rows = E.recommend(fresh, catalog, E.findMerchant('편의점', catalog.merchants), ctx(5000, 'off'));
ok(rows.length === 1 && rows[0].uid === 'onnuri', '새 사용자: 온누리만 보여야 함');
ok(rows[0].r.v === 500 && rows[0].r.verify, '새 사용자: 편의점은 매장마다 달라 확인 필요 표시');
rows = E.recommend(fresh, catalog, null, ctx(5000, 'off'));
ok(rows[0].r.v === 0, '모르는 가게: 상품권 0원');

/* 5. 다른 지역 사용자: 서울사랑상품권 + 가게별 체크 흐름 */
const seoul = JSON.parse(JSON.stringify(fresh));
seoul.settings.local = { enabled: true, name: '서울사랑상품권', rate: 0.07, balance: true };
seoul.owned.push({ uid: 'z', cardId: 'hyundai_zero3', tier: 0 });
const all = () => catalog.merchants.concat(seoul.userMerchants.map(m => Object.assign({ user: true }, m)));
let q = '행복내과의원', m = E.findMerchant(q, all());
ok(m && m.id === 'hospital', '처음엔 일반 병원으로 인식');
rows = E.recommend(seoul, catalog, m, ctx(20000, 'off'));
let loc = rows.find(r => r.uid === 'local');
ok(loc.name === '서울사랑상품권' && Math.round(loc.r.v) === 1400 && loc.r.verify, '서울: 병원은 보통 가능 7%, 확인 필요');
ok(rows.find(r => r.uid === 'onnuri').r.v === 0, '온누리: 병·의원은 보통 안 됨(2026.6 이후 신규 제한)');
let res = E.applyStoreCheck(seoul, m, q, 'local', false);
ok(res.scope === 'new', '업종 대표 항목은 새 가게로 저장');
m = E.findMerchant(q, all());
ok(m.user && m.n === q && m.base === 'hospital', '다음부터는 그 가게로 인식');
rows = E.recommend(seoul, catalog, m, ctx(20000, 'off'));
ok(rows.find(r => r.uid === 'local').r.v === 0, '안 된다고 체크한 가게는 0원');
ok(E.findMerchant('다른내과', all()).id === 'hospital', '다른 병원에는 영향 없음');
E.applyStoreCheck(seoul, m, q, 'onnuri', true);
rows = E.recommend(seoul, catalog, E.findMerchant(q, all()), ctx(20000, 'off'));
ok(rows.find(r => r.uid === 'onnuri').r.v === 2000 && !rows.find(r => r.uid === 'onnuri').r.verify, '된다고 체크하면 확정 계산');
// 브랜드 이름 그대로면 브랜드 전체, 지점 이름이면 그 지점만
res = E.applyStoreCheck(seoul, E.findMerchant('GS25', all()), 'GS25', 'local', true);
ok(res.scope === 'brand' && seoul.merchantFlags.gs25.local === true, 'GS25 전체 체크');
res = E.applyStoreCheck(seoul, E.findMerchant('GS25 역삼점', all()), 'GS25 역삼점', 'local', false);
ok(res.scope === 'new', '지점 이름은 그 지점만 저장');
const br = E.findMerchant('GS25 역삼점', all());
ok(br.user && br.base === 'gs25', '지점은 GS25 혜택을 그대로 받음');
const kk = catalog.cards.find(c => c.id === 'kakao_the');
ok(Math.round(E.evalCard(kk, { uid: 'k', opts: { mode: 'brand' } }, br, ctx(8000, 'off'), []).v) === 400, '지점 저장 후에도 카드 브랜드 혜택 적용');
// 전통시장 온누리 별도 혜택
seoul.settings.onnuri.rate = 0.05; seoul.settings.onnuri.marketRate = 0.10;
rows = E.recommend(seoul, catalog, E.findMerchant('전통시장', all()), ctx(10000, 'off'));
ok(rows.find(r => r.uid === 'onnuri').r.v === 1000, '전통시장은 전통시장 혜택율');
rows = E.recommend(seoul, catalog, E.findMerchant('동네카페', all()), ctx(10000, 'off'));
ok(rows.find(r => r.uid === 'onnuri').r.v === 500, '골목 가게는 일반 혜택율');

/* 6. 날짜가 바뀌어도: 기간 끝난 혜택, 2027년 대중교통 공제 */
const toss = catalog.cards.find(c => c.id === 'toss_kpass');
const r27 = E.evalCard(toss, { uid: 't' }, E.findMerchant('CU', catalog.merchants), ctx(12000, 'off', { date: new Date('2027-02-01T12:00:00') }), []);
ok(r27.v === 0 && /종료/.test(r27.why), '토스 시즌 종료 후 0원 + 이유 표시');
ok(E.taxOf('credit', E.findMerchant('지하철', catalog.merchants), ctx(10000, 'off', { date: new Date('2027-03-01') }), fresh.settings.tax).lab === '신용 15%', '2027년 대중교통은 일반 공제율');
// 월이 바뀌면 지난달 사용량은 한도에 안 잡힘
const mg = catalog.cards.find(c => c.id === 'mg_better');
const led = [{ uid: 'g', ts: new Date('2026-11-20T12:00:00').getTime(), amount: 30000, parts: [{ bid: 'shop', v: 6000 }] }];
ok(E.evalCard(mg, { uid: 'g', tier: 1 }, E.findMerchant('쿠팡', catalog.merchants), ctx(30000, 'on'), led).v === 6000, '지난달 한도 소진은 이번 달에 영향 없음');
const led2 = [{ uid: 'g', ts: new Date('2026-12-02T12:00:00').getTime(), amount: 30000, parts: [{ bid: 'shop', v: 6000 }] }];
ok(E.evalCard(mg, { uid: 'g', tier: 1 }, E.findMerchant('쿠팡', catalog.merchants), ctx(30000, 'on'), led2).v === 0, '이번 달 한도 소진 반영');

/* 7. 직접 입력 카드도 같은 엔진으로 */
const custom = { id: 'c1', custom: true, name: '동네은행 체크', type: 'check', tiers: [0, 200000], benefits: [{ id: 'b0', label: '약국 5%', kind: 'rate', value: 0.05, match: { cats: ['pharmacy'] }, cap: [0, 3000], tierMin: 1 }] };
const st2 = JSON.parse(JSON.stringify(fresh)); st2.customCards.push(custom); st2.owned.push({ uid: 'c', cardId: 'c1', tier: 1 });
rows = E.recommend(st2, catalog, E.findMerchant('약국', catalog.merchants), ctx(100000, 'off'));
ok(rows.find(r => r.uid === 'c').r.v === 3000, '직접 입력 카드 한도 적용');

console.log('범용 검증 ' + n + '개 항목, 전수 계산 ' + evals.toLocaleString() + '건');
if (problems.length) { console.log('문제 ' + problems.length + '건:\n- ' + problems.join('\n- ')); process.exit(1); }
console.log('문제 없음');
