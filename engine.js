/* 카드 추천 계산 엔진 — 화면 코드와 분리되어 있어 Node 테스트에서도 그대로 씁니다. */
(function (root) {
  'use strict';

  const DIRECT_VIA = ['card', 'samsungpay', 'applepay']; // 실물카드처럼 처리되는 결제수단
  const DAY = 86400000;

  const norm = s => String(s || '').toLowerCase().replace(/[\s·\-_.()]/g, '');
  const at = (x, tier) => (Array.isArray(x) ? x[Math.min(tier, x.length - 1)] : x);
  const capOf = (x, tier) => { const v = at(x, tier); return v === undefined || v === null ? Infinity : v; };
  const won = n => Math.round(n).toLocaleString('ko-KR') + '원';

  /* 결제처 찾기: 정확히 같은 이름 > 입력에 별칭이 들어있음(긴 별칭 우선) > 입력으로 시작하는 별칭 */
  function findMerchant(q, merchants) {
    const t = norm(q);
    if (!t) return null;
    let best = null, score = 0;
    for (const m of merchants) {
      for (const a of [m.n, ...(m.a || [])]) {
        const x = norm(a);
        if (!x) continue;
        let sc = x === t ? 1e4 : t.includes(x) ? x.length * 10 : (t.length >= 2 && x.startsWith(t)) ? 1 : 0;
        if (sc && m.user) sc += 5; // 내가 만든 가맹점을 먼저
        if (sc > score) { best = m; score = sc; }
      }
    }
    return best;
  }

  /* 카드에서 지금 켜져 있는 혜택 목록 (기본 혜택 + 선택한 옵션) */
  function activeBenefits(card, inst) {
    const list = (card.benefits || []).slice();
    for (const g of card.optionGroups || []) {
      const pick = (inst && inst.opts && inst.opts[g.id]) || (g.options[0] && g.options[0].id);
      const o = g.options.find(x => x.id === pick) || g.options[0];
      if (o) for (const b of o.benefits) list.push(Object.assign({ _opt: g.id + ':' + o.id }, b));
    }
    return list;
  }

  /* 이번 달·오늘 사용량을 결제 기록에서 모읍니다 */
  function usageOf(ledger, cardUid, date) {
    const y = date.getFullYear(), mo = date.getMonth(), d = date.getDate();
    const u = { month: {}, day: {}, mCnt: {}, dCnt: {}, mAmt: {}, group: {}, spent: 0, lastSpent: 0 };
    const add = (o, k, v) => { o[k] = (o[k] || 0) + v; };
    for (const e of ledger || []) {
      if (e.uid !== cardUid) continue;
      const t = new Date(e.ts);
      const sameMonth = t.getFullYear() === y && t.getMonth() === mo;
      const lastMonth = (t.getFullYear() * 12 + t.getMonth()) === (y * 12 + mo - 1);
      if (lastMonth) u.lastSpent += e.amount;
      if (!sameMonth) continue;
      u.spent += e.amount;
      const today = t.getDate() === d;
      for (const p of e.parts || []) {
        add(u.month, p.bid, p.v); add(u.mCnt, p.bid, 1); add(u.mAmt, p.bid, p.amt || e.amount);
        if (p.group) add(u.group, p.group, p.v);
        if (today) { add(u.day, p.bid, p.v); add(u.dCnt, p.bid, 1); }
      }
    }
    return u;
  }

  function timeOk(when, date) {
    if (!when) return true;
    if (when.days && !when.days.includes(date.getDay())) return false;
    if (when.from !== undefined && when.to !== undefined) {
      const h = date.getHours();
      const ok = when.from < when.to ? (h >= when.from && h < when.to) : (h >= when.from || h < when.to);
      if (!ok) return false;
    }
    return true;
  }

  function matchOk(b, m) {
    const mt = b.match || {};
    if (mt.all) {
      if (m && mt.exceptCats && m.cats.some(c => mt.exceptCats.includes(c))) return false;
      return true;
    }
    if (!m) return false;
    if (mt.merchants && mt.merchants.includes(m.id)) return true;
    if (mt.merchants && m.base && mt.merchants.includes(m.base)) return true;
    if (mt.cats && m.cats.some(c => mt.cats.includes(c))) return true;
    return false;
  }

  /* 혜택 하나를 계산. 대상이 아니면 null, 대상인데 조건 미달이면 {v:0, why} */
  function evalBenefit(b, card, tier, m, ctx, u, groupLeft) {
    if (!matchOk(b, m)) return null;
    if (b.ch && ctx.ch !== b.ch) return null;
    const bid = b.id;
    const label = b.label;
    const fail = why => ({ bid, label, v: 0, why, matched: true });
    if (b.until && ctx.date > new Date(b.until + 'T23:59:59')) return fail('혜택 기간 종료(' + b.until + ')');
    if (b.via && !b.via.includes(ctx.via)) return fail(viaName(b.via) + '로 결제해야 적용');
    if (b.noVia && !DIRECT_VIA.includes(ctx.via)) return fail('간편결제는 제외');
    if (!timeOk(b.when, ctx.date)) return fail(whenName(b.when) + '에만 적용');
    if (b.tierMin && tier < b.tierMin) return fail('전월실적 ' + tierLabel(card, b.tierMin) + ' 필요');
    if (b.min && ctx.amount < b.min) return fail('건당 ' + won(b.min) + ' 이상부터');
    if (b.kind === 'voucher') return { bid, label, v: Infinity, voucher: true };

    const mCntCap = capOf(b.monthCount, tier);
    if ((u.mCnt[bid] || 0) >= mCntCap) return fail('이번 달 ' + mCntCap + '회 모두 사용');
    if (b.dayCount && (u.dCnt[bid] || 0) >= b.dayCount) return fail('오늘은 이미 받음 (하루 ' + b.dayCount + '회)');

    let amt = ctx.amount;
    if (b.amountCap !== undefined) {
      const left = capOf(b.amountCap, tier) - (u.mAmt[bid] || 0);
      if (left <= 0) return fail('이번 달 할인 대상 금액 한도 소진');
      amt = Math.min(amt, left);
    }
    if (b.amountMaxPerTxn) amt = Math.min(amt, b.amountMaxPerTxn);

    let v = 0;
    if (b.kind === 'rate') v = amt * at(b.value, tier);
    else if (b.kind === 'fixed') v = Math.min(b.value, ctx.amount);
    else if (b.kind === 'step') { for (const [th, val] of b.steps) if (ctx.amount >= th) v = val; if (!v) return fail(won(b.steps[0][0]) + ' 이상부터'); }
    else if (b.kind === 'perLiter') v = (amt / (b.liter === 'lpg' ? ctx.lpgPrice : ctx.fuelPrice)) * b.value;

    const notes = [];
    if (b.txnCap && v > b.txnCap) { v = b.txnCap; notes.push('건당 ' + won(b.txnCap) + ' 한도'); }
    if (b.dayCap !== undefined) { const l = b.dayCap - (u.day[bid] || 0); if (l <= 0) return fail('오늘 한도 소진'); if (v > l) { v = l; notes.push('하루 ' + won(b.dayCap) + ' 한도'); } }
    const mc = capOf(b.cap, tier);
    if (mc !== Infinity) { const l = mc - (u.month[bid] || 0); if (l <= 0) return fail('이번 달 한도 소진'); if (v > l) { v = l; notes.push('월 ' + won(mc) + ' 한도'); } }
    if (b.group) { const l = groupLeft(b.group); if (l <= 0) return fail('통합 한도 소진'); if (v > l) { v = l; notes.push('통합 한도'); } }
    const verify = !!(b.verify || card.verify);
    return { bid, label, v, amt, group: b.group || null, stack: !!b.stack, unit: b.unit || 'discount', notes, verify };
  }

  function viaName(v) {
    const n = { kbpay: 'KB Pay', nhpay: 'NH Pay', naverpay: '네이버페이', kakaopay: '카카오페이', payco: '페이코', samsungpay: '삼성페이', applepay: '애플페이' };
    return v.map(x => n[x] || x).join('·');
  }
  function whenName(w) {
    const parts = [];
    if (w.days) parts.push(w.days.length === 2 && w.days.includes(0) && w.days.includes(6) ? '주말' : w.days.map(d => '일월화수목금토'[d]).join(''));
    if (w.from !== undefined) parts.push(w.from + '~' + w.to + '시');
    return parts.join(' ');
  }
  function tierLabel(card, i) {
    const v = (card.tiers || [0])[i] || 0;
    return v >= 10000 ? (v / 10000) + '만원 이상' : '조건 없음';
  }

  /* 카드 한 장의 이번 결제 혜택 */
  function evalCard(card, inst, m, ctx, ledger) {
    const tier = Math.min(inst.tier || 0, (card.tiers || [0]).length - 1);
    const u = usageOf(ledger, inst.uid, ctx.date);
    const used = {}; // 이번 계산에서 먼저 쓴 통합 한도
    const groupLeft = gid => {
      const g = (card.groups || {})[gid];
      const cap = g ? capOf(g.cap, tier) : Infinity;
      return cap - (u.group[gid] || 0) - (used[gid] || 0);
    };
    const cands = [], fails = [];
    let voucher = false;
    for (const b of activeBenefits(card, inst)) {
      const r = evalBenefit(b, card, tier, m, ctx, u, groupLeft);
      if (!r) continue;
      if (r.voucher) { voucher = true; continue; }
      if (r.v > 0) cands.push(r); else fails.push(r);
    }
    const main = cands.filter(c => !c.stack).sort((a, b) => b.v - a.v)[0];
    const parts = [];
    // 혜택은 결제 금액을 넘을 수 없어요 (예: 1천원 정액 할인을 500원 결제에)
    let room = Math.max(0, ctx.amount || 0);
    if (main) { const mv = Math.min(main.v, room); room -= mv; parts.push(Object.assign({}, main, { v: mv })); if (main.group) used[main.group] = (used[main.group] || 0) + mv; }
    for (const s of cands.filter(c => c.stack)) {
      let v = Math.min(s.v, room);
      if (s.group) v = Math.min(v, groupLeft(s.group));
      room -= Math.max(0, v);
      if (v > 0) { parts.push(Object.assign({}, s, { v })); if (s.group) used[s.group] = (used[s.group] || 0) + v; }
    }
    const v = parts.reduce((a, p) => a + p.v, 0);
    let why = '';
    if (!v) why = fails.length ? fails[0].why + ' · ' + fails[0].label : '혜택 대상이 아니에요';
    return { v, parts, why, voucher, verify: parts.some(p => p.verify), tier, spent: u.spent, lastSpent: u.lastSpent };
  }

  /* 지역화폐·온누리 (충전할 때 받는 할인)
     가맹 여부 우선순위: 사용자가 체크한 값(가게별·브랜드별) > 데이터의 힌트(likely·varies·unlikely) */
  function acceptState(kind, m, flags) {
    const f = (flags && flags[m.id]) || {};
    if (f[kind] === true || f[kind] === false) return f[kind];
    return m[kind];
  }
  function evalPayMoney(kind, cfg, m, ctx, flags) {
    const name = cfg.name || (kind === 'onnuri' ? '온누리상품권' : '지역사랑상품권');
    if (!cfg.enabled) return null;
    if (ctx.ch === 'on') return { v: 0, why: '오프라인 결제만 돼요', confirmed: true };
    if (!m) return { v: 0, why: '결제처를 고르면 가맹점 여부를 알려줘요', confirmed: true };
    const st = acceptState(kind, m, flags);
    const confirmed = st === true || st === false;
    if (st === false) return { v: 0, why: '이 가게는 ' + name + ' 안 된다고 체크했어요', confirmed, state: st };
    if (st === 'unlikely') return { v: 0, why: '보통 안 되는 곳이에요 (되면 아래에서 체크)', confirmed, state: st };
    if (st !== true && st !== 'likely' && st !== 'varies') return { v: 0, why: name + ' 가맹점인지 체크해 주세요', confirmed, state: st };
    if (cfg.balance === false) return { v: 0, why: name + ' 잔액 없음', confirmed, state: st };
    const rate = (kind === 'onnuri' && m.cats.includes('market') && cfg.marketRate) ? cfg.marketRate : cfg.rate;
    const v = ctx.amount * rate;
    const tail = st === true ? '' : st === 'likely' ? ' · 보통 가능, 가맹점 확인 필요' : ' · 매장마다 달라요, 확인 필요';
    return { v, parts: [{ bid: kind, label: name + ' ' + (rate * 100).toFixed(1).replace('.0', '') + '%' + tail, v }], why: '', verify: st !== true, confirmed, state: st };
  }

  /* 가게별 가맹 체크 저장
     - 내가 만든 가게면 그 가게에 저장
     - '동네 병원'처럼 업종 대표 항목이거나 입력한 이름이 다르면(예: 'GS25 OO점') 새 가게로 저장
     - 브랜드 이름 그대로면 브랜드 전체에 저장 */
  function applyStoreCheck(state, m, q, kind, val) {
    const name = String(q || '').trim();
    if (m.user) {
      const u = state.userMerchants.find(x => x.id === m.id);
      if (u) u[kind] = val;
      return { scope: 'store', name: m.n };
    }
    const same = norm(name) === norm(m.n) || (m.a || []).some(a => norm(a) === norm(name));
    if (m.generic || (name && !same)) {
      const id = 'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const u = { id, n: name || m.n, a: [], ch: m.ch || 'off', cats: m.cats.slice(), base: m.id, local: null, onnuri: null };
      if (m.tax) u.tax = m.tax;
      u[kind] = val;
      state.userMerchants.push(u);
      return { scope: 'new', name: u.n, id };
    }
    state.merchantFlags[m.id] = Object.assign({}, state.merchantFlags[m.id], { [kind]: val });
    return { scope: 'brand', name: m.n };
  }

  /* 연말정산 소득공제 절세액 */
  function taxOf(type, m, ctx, t) {
    if (!t || !t.on) return { v: 0, lab: '' };
    const debit = type !== 'credit';
    let rate = debit ? 0.3 : 0.15, lab = debit ? '체크·현금성 30%' : '신용 15%', special = false;
    const x = m && m.tax;
    if (x === 'none') return { v: 0, lab: '공제 제외' };
    if (x === 'market') { rate = 0.4; lab = '전통시장 40%'; special = true; }
    else if (x === 'transit' && ctx.date.getFullYear() <= 2026) { rate = 0.4; lab = '대중교통 40%'; special = true; }
    else if (x === 'culture' && t.u7k) { rate = 0.3; lab = '문화비 30%'; special = true; }
    if (!t.over25) return { v: 0, lab: '25% 문턱 전' };
    if (!t.limitLeft && !special) return { v: 0, lab: '공제 한도 소진' };
    return { v: ctx.amount * rate * t.rate, lab };
  }

  /* 전체 추천 */
  function recommend(state, catalog, m, ctx) {
    const rows = [];
    const cardById = id => (catalog.cards.find(c => c.id === id) || (state.customCards || []).find(c => c.id === id));
    for (const inst of state.owned || []) {
      const card = cardById(inst.cardId);
      if (!card) continue;
      const r = evalCard(card, inst, m, ctx, state.ledger);
      // K-패스: 등록 카드에만 대중교통 환급
      if (m && m.cats.includes('transit') && card.kpass && state.settings.kpass === inst.uid) {
        const kp = ctx.amount * (state.settings.kpassRate || 0.2);
        r.parts.push({ bid: 'kpass', label: 'K-패스 환급 약 ' + Math.round((state.settings.kpassRate || 0.2) * 100) + '%', v: kp });
        r.v += kp; r.why = '';
      }
      const tx = r.voucher ? { v: 0, lab: '' } : taxOf(card.type, m, ctx, state.settings.tax);
      rows.push({ uid: inst.uid, card, name: inst.nick || card.name, type: card.type, r, tax: tx, total: r.voucher ? Infinity : r.v + tx.v, events: inst.events || [] });
    }
    for (const kind of ['local', 'onnuri']) {
      const cfg = (state.settings[kind]) || {};
      const r = evalPayMoney(kind, cfg, m, ctx, state.merchantFlags);
      if (!r) continue;
      r.parts = r.parts || [];
      const tx = r.v > 0 ? taxOf('debit', m, ctx, state.settings.tax) : { v: 0, lab: '' };
      rows.push({ uid: kind, card: { id: kind, type: kind === 'local' ? 'local' : 'voucher' }, name: cfg.name || (kind === 'local' ? '지역사랑상품권' : '온누리상품권'), type: kind === 'local' ? 'local' : 'gift', r, tax: tx, total: r.v + tx.v, events: [] });
    }
    rows.sort((a, b) => b.total - a.total);
    return rows;
  }

  function eventProgress(ev, ledger, uid) {
    const start = new Date(ev.start + 'T00:00:00').getTime();
    const sum = (ledger || []).filter(e => e.uid === uid && e.ts >= start).reduce((a, e) => a + e.amount, 0);
    return (ev.used || 0) + sum;
  }

  const Engine = { norm, findMerchant, activeBenefits, usageOf, evalCard, evalPayMoney, acceptState, applyStoreCheck, taxOf, recommend, eventProgress, tierLabel, viaName, won, DAY };
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine; else root.Engine = Engine;
})(typeof self !== 'undefined' ? self : this);
