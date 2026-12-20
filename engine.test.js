// 실행: node test/engine.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const E = require('../www/engine.js');
const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '../www/data/catalog.json'), 'utf8'));
const preset = JSON.parse(fs.readFileSync(path.join(__dirname, '../presets/my-preset.json'), 'utf8'));

const merchants = catalog.merchants.concat(preset.userMerchants.map(m => Object.assign({ user: true }, m)));
const find = q => E.findMerchant(q, merchants);
const state = JSON.parse(JSON.stringify(preset));
state.ledger = [];
const ctx = (amount, ch, extra) => Object.assign({ amount, ch, via: 'card', date: new Date('2026-12-16T12:00:00'), fuelPrice: 1700, lpgPrice: 1100 }, extra);
const top = (q, amount, ch, extra) => E.recommend(state, catalog, find(q), ctx(amount, ch, extra));
const val = (rows, uid) => rows.find(r => r.uid === uid);
let n = 0; const ok = (c, msg) => { assert.ok(c, msg); n++; };

// 결제처 인식
ok(find('쿠팡').id === 'coupang', '쿠팡');
ok(find('쿠팡와우').id === 'coupangwow', '쿠팡와우');
ok(find('이마트').id === 'emart', '이마트');
ok(find('이마트에브리데이').id === 'emarteveryday', '에브리데이');
ok(find('배민').id === 'baemin', '배민');
ok(find('탕정열린이비인후과').id === 'u_tangjeong_ent', '사용자 가맹점 우선');
ok(find('이비인후과').id === 'hospital', '일반 병원');

// 쿠팡 3만원: 더나은 20% (월 6천원)
let rows = top('쿠팡', 30000, 'on');
ok(val(rows, 'mg').r.v === 6000, '더나은 쿠팡 6천원');
// GS25 8천원: 카카오 THE 5% = 400
rows = top('GS25', 8000, 'off');
ok(Math.round(val(rows, 'kakao').r.v) === 400, '카카오 GS25 400');
// 지역화폐 10%
ok(Math.round(val(rows, 'local').r.v) === 800, '아산페이 800');
// 탕정열린이비인후과: 지역화폐·온누리 불가, VITA 20%
rows = top('탕정열린이비인후과', 8000, 'off');
ok(val(rows, 'local').r.v === 0 && val(rows, 'onnuri').r.v === 0, '탕정열린 불가');
ok(Math.round(val(rows, 'vita').r.v) === 1600, 'VITA 20%');
// 온빛약국: 온누리만
rows = top('온빛약국', 12000, 'off');
ok(val(rows, 'local').r.v === 0 && val(rows, 'onnuri').r.v > 0, '온빛 온누리만');
// RPM 주유 6만원 → 약 35L × 100P
rows = top('주유소', 60000, 'off');
ok(Math.round(val(rows, 'rpm').r.v) === Math.round(60000 / 1700 * 100), 'RPM 주유');
// RPM 이마트 3.5% (100~150만 구간)
rows = top('이마트', 80000, 'off');
ok(Math.round(val(rows, 'rpm').r.v) === 2800, 'RPM 특별적립 3.5%');
// 보육료 → 국민행복 바우처
rows = top('어린이집', 300000, 'off');
ok(rows[0].uid === 'nh' && rows[0].total === Infinity, '바우처 1위');
// 케이뱅크 여기서 더: 1만원 미만 제외, 하루 700원
rows = top('CU', 8000, 'off');
ok(val(rows, 'kbank').r.v === 0, '케이뱅크 1만원 미만 0');
rows = top('CU', 20000, 'off');
ok(val(rows, 'kbank').r.v === 700, '케이뱅크 하루 700원');
// 토스: 하루 첫 결제만 (기록 후 두 번째는 0)
rows = top('CU', 12000, 'off');
ok(val(rows, 'toss').r.v === 500, '토스 500원');
state.ledger.push({ id: 'x', ts: new Date('2026-12-16T09:00:00').getTime(), uid: 'toss', amount: 12000, parts: [{ bid: 'conv', v: 500 }] });
rows = top('CU', 12000, 'off');
ok(val(rows, 'toss').r.v === 0, '토스 오늘 두 번째 0');
state.ledger = [];
// 연말정산: 체크 30% vs 신용 15% (세율 16.5%)
rows = top('아무데나', 20000, 'off');
ok(Math.round(val(rows, 'mg').tax.v) === 990 && Math.round(val(rows, 'rpm').tax.v) === 495, '연말정산');
// 시간대: Mr.Life Night 할인은 21시 이후만 → 프리셋엔 없음, 엔진 직접 확인
const mr = catalog.cards.find(c => c.id === 'shinhan_mrlife');
const inst = { uid: 't', cardId: 'shinhan_mrlife', tier: 1 };
ok(E.evalCard(mr, inst, find('쿠팡'), ctx(20000, 'on'), []).v === 0, '낮엔 Night 0');
ok(E.evalCard(mr, inst, find('쿠팡'), ctx(20000, 'on', { date: new Date('2026-12-16T22:00:00') }), []).v === 2000, '밤 10%');
// 간편결제 조건: 더나은 간편결제 20%는 네이버페이로만
rows = top('네이버쇼핑', 20000, 'on', { via: 'naverpay' });
ok(val(rows, 'mg').r.v === 4000, '더나은 네이버페이 20%');
// 우리 SHOPPING+ 간편결제 추가 5% 중복
const wo = catalog.cards.find(c => c.id === 'woori_shopping');
ok(Math.round(E.evalCard(wo, { uid: 'w', tier: 1 }, find('G마켓'), ctx(10000, 'on', { via: 'naverpay' }), []).v) === 1500, '우리 15%');

console.log('엔진 테스트 ' + n + '개 통과');
