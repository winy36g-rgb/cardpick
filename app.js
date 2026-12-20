/* 카드추천 앱 화면 */
(function () {
  'use strict';
  const E = window.Engine;
  const KEY = 'cp.state.v1', CAT_KEY = 'cp.catalog.v1';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const won = E.won;
  const uid = () => Math.random().toString(36).slice(2, 9);
  const TYPE = { credit: '신용', check: '체크', prepaid: '선불', local: '지역상품권', gift: '상품권' };
  const VIA = [['card', '카드 직접'], ['samsungpay', '삼성페이'], ['applepay', '애플페이'], ['kbpay', 'KB Pay'], ['nhpay', 'NH Pay'], ['naverpay', '네이버페이'], ['kakaopay', '카카오페이'], ['payco', '페이코']];
  const DEFAULT_QUICK = ['쿠팡', '네이버쇼핑', 'GS25', 'CU', '스타벅스', '메가커피', '이마트', '다이소', '배달의민족', '지하철', '주유소', '병원'];

  const DEFAULTS = {
    owned: [], customCards: [], userMerchants: [], merchantFlags: {}, ledger: [],
    settings: {
      tax: { on: true, rate: 0.165, over25: true, limitLeft: true, u7k: true },
      kpass: '', kpassRate: 0.2,
      local: { enabled: false, name: '지역사랑상품권', rate: 0.10, balance: true },
      onnuri: { enabled: true, name: '온누리상품권', rate: 0.10, marketRate: 0.10, balance: true },
      fuelPrice: 1700, lpgPrice: 1100,
      dataUrl: '', reportUrl: ''
    },
    last: { q: '', amount: 15000, via: 'card' }
  };

  let S = load();
  let CAT = { cards: [], merchants: [], categories: {}, version: '-' };
  let tab = 'home';
  const ui = { q: S.last.q, amount: S.last.amount, ch: 'off', chAuto: true, via: S.last.via || 'card', time: null };

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (s) return merge(JSON.parse(JSON.stringify(DEFAULTS)), s);
    } catch (e) { /* 저장소를 못 쓰면 기본값 */ }
    return JSON.parse(JSON.stringify(DEFAULTS));
  }
  function merge(a, b) {
    for (const k of Object.keys(b)) {
      if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) merge(a[k], b[k]);
      else a[k] = b[k];
    }
    return a;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('저장 공간을 쓸 수 없어요'); } }
  function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), 2200); }

  /* ---------- 카드 데이터 ---------- */
  async function loadCatalog() {
    let bundled = validCatalog(window.CARDPICK_CATALOG) ? window.CARDPICK_CATALOG : null;
    if (!bundled) try { bundled = await (await fetch('catalog.json')).json(); } catch (e) { /* 번들 없음 */ }
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(CAT_KEY) || 'null'); } catch (e) { /* 무시 */ }
    CAT = (cached && (!bundled || cached.version > bundled.version)) ? cached : (bundled || cached || CAT);
  }
  function validCatalog(c) { return c && Array.isArray(c.cards) && Array.isArray(c.merchants) && typeof c.version === 'string'; }
  async function updateCatalog() {
    const url = (S.settings.dataUrl || '').trim();
    if (!url) { toast('설정에서 데이터 주소를 먼저 넣어 주세요'); return; }
    const get = async u => {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12000);
      try { const res = await fetch(u + (u.includes('?') ? '&' : '?') + 't=' + Date.now(), { signal: ctl.signal, cache: 'no-store' }); if (!res.ok) throw new Error(res.status); return await res.json(); }
      finally { clearTimeout(t); }
    };
    try {
      let c;
      try { c = await get(url); }
      catch (e) { // 예전 주소(/data/catalog.json)면 새 위치(/catalog.json)로 다시 시도
        if (!/\/data\/catalog\.json$/.test(url)) throw e;
        c = await get(url.replace(/\/data\/catalog\.json$/, '/catalog.json'));
        S.settings.dataUrl = url.replace(/\/data\/catalog\.json$/, '/catalog.json');
      }
      if (!validCatalog(c)) throw new Error('형식이 맞지 않아요');
      const newer = c.version !== CAT.version;
      CAT = c; localStorage.setItem(CAT_KEY, JSON.stringify(c));
      S.settings.lastCheck = new Date().toISOString(); save();
      toast(newer ? '카드 정보를 ' + c.version + ' 버전으로 바꿨어요' : '이미 최신이에요');
      render();
    } catch (e) { toast('최신화 실패: 인터넷 연결이나 주소를 확인해 주세요'); }
  }
  const allMerchants = () => CAT.merchants.concat(S.userMerchants.map(m => Object.assign({ user: true }, m)));
  const cardOf = id => CAT.cards.find(c => c.id === id) || S.customCards.find(c => c.id === id);
  const catName = c => (CAT.categories || {})[c] || c;

  /* ---------- 탭 ---------- */
  function setTab(t) {
    tab = t;
    document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === t ? 'page' : 'false'));
    $('#title').textContent = { home: '결제 카드 추천', cards: '내 카드', ledger: '결제 기록', settings: '설정' }[t];
    render(); window.scrollTo(0, 0);
  }
  function render() { ({ home: renderHome, cards: renderCards, ledger: renderLedger, settings: renderSettings })[tab](); }

  /* ---------- 추천 ---------- */
  function ctxNow() {
    const d = ui.time ? new Date(ui.time) : new Date();
    return { amount: Math.max(0, +ui.amount || 0), ch: ui.ch, via: ui.via, date: d, fuelPrice: S.settings.fuelPrice || 1700, lpgPrice: S.settings.lpgPrice || 1100 };
  }
  function quickList() {
    const cnt = {};
    for (const e of S.ledger.slice(-200)) if (e.mname) cnt[e.mname] = (cnt[e.mname] || 0) + 1;
    const top = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]).slice(0, 8);
    return top.length >= 4 ? top : DEFAULT_QUICK;
  }
  function localISO(d) { const p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()); }

  function renderHome() {
    const noCards = !S.owned.length;
    if (noCards && !S.settings.local.enabled && !S.settings.onnuri.enabled) {
      $('#view').innerHTML = `<div class="empty stack"><h2>먼저 내 카드를 등록해 주세요</h2><p>가지고 있는 카드를 고르면 결제할 때마다 가장 이득인 카드를 알려드려요.</p>
        <div class="btns" style="justify-content:center"><button class="btn" data-act="add-card">내 카드 고르기</button><button class="btn ghost" data-act="restore">백업 복원</button></div></div>`;
      return;
    }
    const names = allMerchants().map(m => `<option value="${esc(m.n)}">`).join('');
    $('#view').innerHTML = `
      <div class="stack">
        ${noCards ? `<div class="card stack"><b>내 카드를 등록하면 카드별 혜택도 비교해 드려요</b><p class="small">지금은 상품권 혜택만 계산해요.</p><div class="btns"><button class="btn sm" type="button" data-act="add-card">내 카드 고르기</button><button class="btn sm ghost" type="button" data-act="restore">백업 복원</button></div></div>` : ''}
        <label for="q">결제처 (매장 또는 사이트)<input id="q" type="text" list="mlist" autocomplete="off" placeholder="예: 쿠팡, GS25, 동네 병원" value="${esc(ui.q)}"><datalist id="mlist">${names}</datalist></label>
        <div class="chips" id="quick">${quickList().map(x => `<button class="chip" type="button" data-q="${esc(x)}">${esc(x)}</button>`).join('')}</div>
        <div class="row2">
          <label for="amt">금액 (원)<input id="amt" type="number" inputmode="numeric" min="0" step="100" value="${esc(ui.amount)}"></label>
          <div style="display:grid;gap:5px"><span style="font-weight:500;font-size:15px">결제 방식</span>
            <div class="seg"><button type="button" data-ch="off" aria-pressed="${ui.ch === 'off'}">오프라인</button><button type="button" data-ch="on" aria-pressed="${ui.ch === 'on'}">온라인</button></div></div>
        </div>
        <div class="row2">
          <label for="via">결제 수단<select id="via">${VIA.map(([v, n]) => `<option value="${v}"${ui.via === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
          <label for="when">결제 시각<input id="when" type="datetime-local" value="${esc(ui.time || localISO(new Date()))}"></label>
        </div>
        <p class="hint" id="hint"></p>
        <div id="storecheck"></div>
      </div>
      <div id="result"></div>`;
    calc();
  }

  function calc() {
    const m = E.findMerchant(ui.q, allMerchants());
    if (m && ui.chAuto && m.ch && m.ch !== ui.ch) { ui.ch = m.ch; document.querySelectorAll('[data-ch]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ch === ui.ch))); }
    const hint = $('#hint');
    if (hint) hint.textContent = ui.q ? (m ? '인식: ' + m.n + ' · ' + m.cats.map(catName).join(', ') : '목록에 없는 곳이에요. 설정 > 내 가맹점에서 추가할 수 있어요.') : '';
    document.querySelectorAll('#quick .chip').forEach(b => b.setAttribute('aria-pressed', String(!!m && E.findMerchant(b.dataset.q, allMerchants()) === m)));
    const ctx = ctxNow();
    const rows = E.recommend(S, CAT, m, ctx);
    S.last = { q: ui.q, amount: ui.amount, via: ui.via }; save();
    drawStoreCheck(m, rows, ctx);
    const out = $('#result');
    if (!out) return;
    const best = rows[0];
    const events = [];
    for (const inst of S.owned) for (const ev of inst.events || []) {
      if (ctx.date > new Date(ev.until + 'T23:59:59')) continue;
      const prog = E.eventProgress(ev, S.ledger, inst.uid);
      if (prog >= ev.goal) continue;
      const c = cardOf(inst.cardId);
      events.push(`<b>${esc(c ? c.name : '')} 이벤트</b>: ${esc(ev.label)} — ${won(ev.goal - prog)} 남음${ctx.amount >= ev.goal - prog ? ', 이번 결제로 <b>달성</b>' : ''} (${esc(ev.until)}까지)`);
    }
    let head = '';
    if (!ctx.amount) head = `<div class="best"><p class="name">금액을 넣어 주세요</p></div>`;
    else if (best && best.total === Infinity) head = `<div class="best"><p class="lab">추천</p><p class="name">${esc(best.name)}</p><p class="won"><b>바우처</b>로 결제</p><p class="why">정부 바우처 사용처는 이 카드로 결제해야 지원금이 차감돼요.</p></div>`;
    else if (!best || best.total <= 0) head = `<div class="best"><p class="lab">추천</p><p class="name">혜택 카드 없음</p><p class="why">어떤 카드든 같아요. 전월실적을 채워야 하는 카드로 결제하세요.</p></div>`;
    else {
      const sec = rows[1];
      head = `<div class="best"><p class="lab">추천 카드${S.settings.tax.on ? ' · 연말정산 포함' : ''}</p><p class="name">${esc(best.name)}</p>
        <p class="won">약 <b>${won(best.total)}</b> · ${(best.total / ctx.amount * 100).toFixed(1)}%</p>
        <p class="why">${esc(partText(best, true))}${sec && sec.total > 0 && sec.total !== Infinity ? ' · 다음은 ' + esc(sec.name) + ' ' + won(sec.total) : ''}</p>
        ${events.map(e => `<p class="event">${e}</p>`).join('')}
        ${cmpLine(rows)}</div>`;
    }
    const fin = rows.filter(r => r.total !== Infinity);
    const mx = Math.max(1, ...fin.map(r => r.total));
    const list = rows.map((r, i) => {
      const inf = r.total === Infinity;
      const p1 = inf ? 100 : r.r.v / mx * 100, p2 = inf ? 0 : r.tax.v / mx * 100;
      const tags = `<span class="tag">${TYPE[r.type] || ''}</span>${r.r.verify ? '<span class="tag v">확인 필요</span>' : ''}`;
      const note = inf ? '바우처 결제' : (r.r.v > 0 ? partText(r) : r.r.why) + (S.settings.tax.on && r.tax.lab ? ' · 연말정산 ' + (r.tax.v > 0 ? '약 ' + won(r.tax.v) + ' (' + r.tax.lab + ')' : r.tax.lab) : '');
      return `<div class="r${i === 0 && r.total > 0 ? ' top' : ''}${r.total <= 0 ? ' zero' : ''}">
        <div class="hd"><span>${esc(r.name)}${tags}</span><b>${inf ? '바우처' : won(r.total) + ' · ' + (ctx.amount ? (r.total / ctx.amount * 100).toFixed(1) : 0) + '%'}</b></div>
        <div class="bar"><i style="width:${p1.toFixed(1)}%"></i><i class="t" style="width:${p2.toFixed(1)}%"></i></div>
        <div class="nt"><span>${esc(note)}</span>${ctx.amount ? `<button class="rec" type="button" data-rec="${esc(r.uid)}">결제 기록</button>` : ''}</div></div>`;
    }).join('');
    out.innerHTML = head + (S.settings.tax.on ? `<div class="legend"><span><i style="background:var(--sky)"></i>카드 혜택</span><span><i style="background:repeating-linear-gradient(135deg,#4f8fc0 0 4px,#3a719c 4px 8px)"></i>연말정산 절세</span></div>` : '') + `<div class="rows">${list}</div>
      <p class="small" style="margin-top:14px">계산은 공개된 카드 조건으로 낸 예상치예요. ‘확인 필요’는 일부 한도가 확인되지 않은 카드예요. ‘결제 기록’을 누르면 이번 달 한도와 횟수가 자동으로 반영돼요.</p>`;
    out._rows = rows; out._m = m; out._ctx = ctx;
  }

  /* 가게별 지역상품권·온누리 체크 */
  function drawStoreCheck(m, rows, ctx) {
    const box = $('#storecheck'); if (!box) return;
    const kinds = ['local', 'onnuri'].filter(k => S.settings[k].enabled);
    if (!m || !ui.q.trim() || ctx.ch === 'on' || !kinds.length) { box.innerHTML = ''; return; }
    const same = E.norm(ui.q) === E.norm(m.n) || (m.a || []).some(a => E.norm(a) === E.norm(ui.q));
    const target = m.user ? `‘${esc(m.n)}’` : (m.generic || !same) ? `‘${esc(ui.q.trim())}’ (새 가게로 저장)` : `${esc(m.n)} 전체`;
    const line = k => {
      const name = S.settings[k].name || (k === 'local' ? '지역사랑상품권' : '온누리상품권');
      const st = E.acceptState(k, m, S.merchantFlags);
      const hint = st === true ? '된다고 체크함' : st === false ? '안 된다고 체크함' : st === 'likely' ? '보통 가능' : st === 'varies' ? '매장마다 다름' : st === 'unlikely' ? '보통 안 됨' : '모름';
      return `<div class="item"><span>${esc(name)}<br><span class="small">${hint}</span></span><span class="btns">
        <button class="btn sm${st === true ? '' : ' ghost'}" type="button" data-store="${k}" data-val="1">된다</button>
        <button class="btn sm${st === false ? ' warn' : ' ghost'}" type="button" data-store="${k}" data-val="0">안 된다</button></span></div>`;
    };
    box.innerHTML = `<details${kinds.some(k => { const st = E.acceptState(k, m, S.merchantFlags); return st !== true && st !== false; }) ? ' open' : ''}><summary>이 가게에서 상품권이 되나요? · ${target}</summary><div class="list" style="margin-top:8px">${kinds.map(line).join('')}</div>
      <p class="small" style="margin-top:6px">한 번 체크하면 다음부터 그대로 계산해요. 설정 > 내 가맹점에서 고칠 수 있어요.</p></details>`;
  }
  function storeCheck(kind, val) {
    const m = E.findMerchant(ui.q, allMerchants()); if (!m) return;
    const r = E.applyStoreCheck(S, m, ui.q, kind, val);
    save();
    toast(r.scope === 'new' ? '‘' + r.name + '’을 내 가맹점으로 저장했어요' : r.scope === 'brand' ? r.name + ' 전체에 반영했어요' : '‘' + r.name + '’에 반영했어요');
    calc();
  }
  function partText(r, withTax) {
    const p = r.r.parts || [];
    const s = p.map(x => x.label + (x.notes && x.notes.length ? ' (' + x.notes.join(', ') + ')' : '')).join(' + ');
    return s + (withTax && S.settings.tax.on && r.tax.v > 0 ? (s ? ' + ' : '') + '연말정산 약 ' + won(r.tax.v) : '');
  }
  function cmpLine(rows) {
    if (!S.settings.tax.on) return '';
    const b = k => rows.filter(r => (k === 'credit' ? r.type === 'credit' : r.type === 'check') && r.total !== Infinity)[0];
    const c = b('credit'), d = b('check');
    if (!c || !d) return '';
    return `<p class="cmp">신용 최선 ${esc(c.name)} ${won(c.total)} · 체크 최선 ${esc(d.name)} ${won(d.total)}</p>`;
  }
  function record(uidv) {
    const out = $('#result'); if (!out || !out._rows) return;
    const r = out._rows.find(x => x.uid === uidv); if (!r) return;
    const m = out._m, ctx = out._ctx;
    S.ledger.push({ id: uid(), ts: ctx.date.getTime(), uid: r.uid, name: r.name, amount: ctx.amount, mid: m ? m.id : null, mname: m ? m.n : (ui.q || '기타'), benefit: r.r.v === Infinity ? 0 : Math.round(r.r.v),
      parts: (r.r.parts || []).filter(p => p.bid !== 'kpass').map(p => ({ bid: p.bid, v: Math.round(p.v), group: p.group || null, amt: p.amt || ctx.amount })) });
    save(); toast(r.name + '로 ' + won(ctx.amount) + ' 결제를 기록했어요'); calc();
  }

  /* ---------- 내 카드 ---------- */
  function tierOptions(card, sel) {
    return (card.tiers || [0]).map((t, i) => `<option value="${i}"${i === sel ? ' selected' : ''}>${t ? (t / 10000) + '만원 이상' : (i === 0 && (card.tiers || []).length > 1 ? (card.tiers[1] / 10000) + '만원 미만' : '조건 없음')}</option>`).join('');
  }
  function renderCards() {
    const cards = S.owned.map(inst => {
      const c = cardOf(inst.cardId);
      if (!c) return `<div class="card"><p>삭제된 카드 데이터예요.</p><button class="btn warn sm" data-del="${esc(inst.uid)}">목록에서 빼기</button></div>`;
      const u = E.usageOf(S.ledger, inst.uid, new Date());
      const groups = (c.optionGroups || []).map(g => `<label>${esc(g.label)}<select data-opt="${esc(inst.uid)}" data-g="${esc(g.id)}">${g.options.map(o => `<option value="${esc(o.id)}"${(inst.opts || {})[g.id] === o.id ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select></label>`).join('');
      const evs = (inst.events || []).map(ev => `<div class="item"><span class="small">${esc(ev.label)} · ${won(E.eventProgress(ev, S.ledger, inst.uid))} / ${won(ev.goal)} · ${esc(ev.until)}까지</span><button class="btn warn sm" data-delev="${esc(inst.uid)}|${esc(ev.id)}">삭제</button></div>`).join('');
      const benefits = E.activeBenefits(c, inst).map(b => `<li>${esc(b.label)}${b.tierMin ? ' (실적 ' + esc(E.tierLabel(c, b.tierMin)) + ')' : ''}${b.verify ? ' · 확인 필요' : ''}</li>`).join('');
      return `<div class="card">
        <div class="ct"><div><h3>${esc(inst.nick || c.name)}</h3><p class="small">${esc(c.issuer || '')} · ${TYPE[c.type] || ''}${c.fee ? ' · 연회비 ' + won(c.fee) : ''}${c.custom ? ' · 직접 입력' : ''}</p></div>
        <button class="btn warn sm" data-del="${esc(inst.uid)}">삭제</button></div>
        ${(c.tiers || [0]).length > 1 ? `<label>전월실적 구간<select data-tier="${esc(inst.uid)}">${tierOptions(c, inst.tier || 0)}</select></label>` : ''}
        <p class="small">이번 달 기록 ${won(u.spent)} · 지난달 기록 ${won(u.lastSpent)}</p>
        ${groups}
        <details><summary>혜택 보기</summary><ul>${benefits}</ul>${(c.notes || []).map(n => `<p>${esc(n)}</p>`).join('')}${c.source ? `<p>출처: <a href="${esc(c.source.url)}" target="_blank" rel="noopener" style="color:var(--sky)">${esc(c.source.url)}</a> (${esc(c.source.checked)} 확인)</p>` : ''}</details>
        ${evs}
        <div class="btns"><button class="btn ghost sm" data-addev="${esc(inst.uid)}">이벤트 추가</button>${c.custom ? `<button class="btn ghost sm" data-editcard="${esc(c.id)}">혜택 수정</button><button class="btn ghost sm" data-share="${esc(c.id)}">공유 코드</button>` : ''}${c.custom ? '' : `<button class="btn ghost sm" data-report="${esc(c.id)}">정보 수정 요청</button>`}</div>
      </div>`;
    }).join('');
    const kpassOpts = S.owned.filter(i => { const c = cardOf(i.cardId); return c && c.kpass; });
    $('#view').innerHTML = `
      <div class="btns"><button class="btn" data-act="add-card">내 카드 고르기 (${S.owned.length}장)</button></div>
      <div class="list" style="margin-top:14px">${cards || '<p class="empty">아직 등록한 카드가 없어요.</p>'}</div>
      <h2>K-패스</h2>
      <div class="panel stack"><label>교통비 환급 받는 카드<select id="kpass"><option value="">없음</option>${kpassOpts.map(i => `<option value="${esc(i.uid)}"${S.settings.kpass === i.uid ? ' selected' : ''}>${esc(cardOf(i.cardId).name)}</option>`).join('')}</select></label>
        <label>환급률<select id="kpassRate">${[[0.2, '일반 20%'], [0.3, '청년·2자녀 30%'], [0.5, '3자녀 이상 50%'], [0.53, '저소득 53%']].map(([v, n]) => `<option value="${v}"${S.settings.kpassRate === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
      <h2>지역사랑상품권 · 온누리상품권</h2>
      ${payMoneyBox('local')}${payMoneyBox('onnuri')}
      <p class="small" style="margin-top:8px">가게마다 사용 가능 여부는 설정 > 내 가맹점에서 바꿀 수 있어요.</p>`;
  }
  function payMoneyBox(kind) {
    const c = S.settings[kind];
    return `<div class="panel stack" style="margin-top:10px">
      <label class="tg"><input type="checkbox" data-pm="${kind}" data-k="enabled"${c.enabled ? ' checked' : ''}>${kind === 'local' ? '지역사랑상품권 사용' : '온누리상품권 사용'}</label>
      <div class="row2"><label>이름<input type="text" data-pm="${kind}" data-k="name" value="${esc(c.name)}" placeholder="${kind === 'local' ? '예: 서울사랑상품권, 인천e음' : '온누리상품권'}"></label>
      <label>${kind === 'onnuri' ? '골목·일반 가맹점 혜택 (%)' : '구매 할인·캐시백 (%)'}<input type="number" inputmode="decimal" step="0.5" data-pm="${kind}" data-k="rate" value="${esc(+(c.rate * 100).toFixed(2))}"></label></div>
      ${kind === 'onnuri' ? `<label>전통시장 혜택 (%)<input type="number" inputmode="decimal" step="0.5" data-pm="onnuri" data-k="marketRate" value="${esc(+((c.marketRate || c.rate) * 100).toFixed(2))}"></label><p class="small">2027년 개편으로 쓰는 곳(전통시장·지방 골목·수도권 골목)에 따라 혜택이 달라져요. 디지털온누리 앱에서 확인해 넣어 주세요.</p>` : `<p class="small">지자체마다 할인율과 가맹 기준이 달라요. 사는 곳의 상품권 앱 기준으로 넣어 주세요.</p>`}
      <label class="tg"><input type="checkbox" data-pm="${kind}" data-k="balance"${c.balance !== false ? ' checked' : ''}>잔액이 있어요</label></div>`;
  }

  /* 카드 추가 */
  /* 내 카드 고르기: 전체 목록에서 체크로 선택, 없는 카드는 바로 직접 추가 */
  function openAddCard() {
    const ownedIds = new Set(S.owned.map(i => i.cardId));
    const sel = new Set(ownedIds);
    let type = '';
    const pool = () => CAT.cards.concat(S.customCards);
    dialog(`<div class="dlg-h"><h3>내 카드 고르기</h3><button class="x" value="close" aria-label="닫기">×</button></div>
      <input type="text" id="cs" placeholder="카드 이름이나 카드사 검색" autocomplete="off">
      <div class="seg" id="ctype">${[['', '전체'], ['check', '체크'], ['credit', '신용'], ['prepaid', '선불']].map(([v, n]) => `<button type="button" data-t="${v}" aria-pressed="${v === type}">${n}</button>`).join('')}</div>
      <div id="clist" class="picklist"></div>
      <div class="pickfoot">
        <div class="btns"><button class="btn ghost sm" type="button" id="p_new">+ 목록에 없는 카드 직접 추가</button><button class="btn ghost sm" type="button" id="p_imp">공유 코드로 추가</button></div>
        <button class="btn" type="button" id="p_done">완료</button>
      </div>`, f => {
      const draw = () => {
        if (!CAT.cards.length) { $('#clist').innerHTML = '<div class="empty"><p>카드 데이터를 불러오지 못했어요.</p><button class="btn sm" type="button" data-act="update">카드 정보 다시 받기</button></div>'; return; }
        const t = E.norm($('#cs').value);
        const list = pool().filter(c => (!type || c.type === type) && (!t || E.norm(c.name + (c.issuer || '')).includes(t)));
        const by = {};
        for (const c of list) (by[c.custom ? '직접 입력한 카드' : (c.issuer || '기타')] ||= []).push(c);
        const keys = Object.keys(by).sort((x, y) => (x === '직접 입력한 카드') - (y === '직접 입력한 카드') || x.localeCompare(y, 'ko'));
        $('#clist').innerHTML = keys.map(k => `<p class="pick-h">${esc(k)}</p>` + by[k].map(c => `<label class="pick${sel.has(c.id) ? ' on' : ''}"><input type="checkbox" data-c="${esc(c.id)}"${sel.has(c.id) ? ' checked' : ''}>
            <span>${esc(c.name)}<br><span class="small">${TYPE[c.type] || ''}${c.fee ? ' · 연회비 ' + won(c.fee) : ''}${c.verify || (c.benefits || []).some(b => b.verify) ? ' · 일부 확인 필요' : ''}</span></span></label>`).join('')).join('')
          || `<div class="empty"><p>‘${esc($('#cs').value)}’ 카드가 목록에 없어요.</p><button class="btn sm" type="button" id="p_new2">이 이름으로 직접 추가</button></div>`;
        const n2 = $('#p_new2'); if (n2) n2.addEventListener('click', () => newCard($('#cs').value.trim()));
        $('#p_done').textContent = '완료 · ' + sel.size + '장 선택';
      };
      const apply = () => {
        let add = 0, del = 0;
        for (const id of sel) if (!ownedIds.has(id)) {
          const c = cardOf(id); if (!c) continue;
          const inst = { uid: uid(), cardId: id, tier: Math.min(1, (c.tiers || [0]).length - 1), opts: {} };
          S.owned.push(inst); add++;
          if (c.kpass && !S.settings.kpass) S.settings.kpass = inst.uid;
        }
        const keep = S.owned.filter(i => sel.has(i.cardId) || !cardOf(i.cardId));
        del = S.owned.length - keep.length; S.owned = keep;
        if (S.settings.kpass && !S.owned.some(i => i.uid === S.settings.kpass)) S.settings.kpass = '';
        save();
        return { add, del };
      };
      const newCard = name => { apply(); openCardEditor(null, { name, after: openAddCard }); };
      $('#cs').addEventListener('input', draw);
      $('#ctype').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (!b) return; type = b.dataset.t; document.querySelectorAll('#ctype button').forEach(x => x.setAttribute('aria-pressed', x === b)); draw(); });
      $('#clist').addEventListener('change', e => {
        const x = e.target.closest('[data-c]'); if (!x) return;
        if (x.checked) sel.add(x.dataset.c); else sel.delete(x.dataset.c);
        x.closest('.pick').classList.toggle('on', x.checked);
        $('#p_done').textContent = '완료 · ' + sel.size + '장 선택';
      });
      $('#p_new').addEventListener('click', () => newCard($('#cs').value.trim()));
      $('#p_imp').addEventListener('click', () => { apply(); importCard(); });
      f.addEventListener('click', e => { if (e.target.closest('#clist [data-act="update"]')) updateCatalog().then(draw); });
      $('#p_done').addEventListener('click', () => {
        const r = apply(); closeDlg();
        toast(r.add || r.del ? [r.add ? r.add + '장 추가' : '', r.del ? r.del + '장 뺌' : ''].filter(Boolean).join(' · ') : '바뀐 카드가 없어요');
        render();
      });
      draw();
    });
  }

  /* 직접 입력 카드 편집기 */
  const KIND = [['rate', '정률 (%)'], ['fixed', '정액 (원)'], ['perLiter', '리터당 (원)']];
  function benRow(b, card) {
    b = b || { label: '', match: { all: true }, kind: 'rate', value: 0.01 };
    const tgt = b.match.all ? 'all' : (b.match.merchants && b.match.merchants.length ? 'm' : 'c');
    const cats = Object.keys(CAT.categories || {});
    const mnames = (b.match.merchants || []).map(id => (allMerchants().find(m => m.id === id) || {}).n || id).join(', ');
    const val = b.kind === 'rate' ? +(b.value * 100).toFixed(3) : b.value;
    const tiers = (card && card.tiers) || [0];
    return `<div class="ben">
      <div class="dlg-h"><input type="text" data-f="label" placeholder="혜택 이름 (예: 편의점 10%)" value="${esc(b.label)}"><button class="x" type="button" data-rmben aria-label="혜택 삭제">×</button></div>
      <div class="row2"><label>대상<select data-f="tgt"><option value="all"${tgt === 'all' ? ' selected' : ''}>모든 결제</option><option value="c"${tgt === 'c' ? ' selected' : ''}>업종 선택</option><option value="m"${tgt === 'm' ? ' selected' : ''}>가맹점 이름</option></select></label>
      <label>방식<select data-f="kind">${KIND.map(([k, n]) => `<option value="${k}"${b.kind === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
      <div class="catbox" data-f="cats">${cats.map(c => `<label><input type="checkbox" value="${c}"${(b.match.cats || []).includes(c) ? ' checked' : ''}>${esc(CAT.categories[c])}</label>`).join('')}</div>
      <label>가맹점 이름 (쉼표로 구분)<input type="text" data-f="merchants" value="${esc(mnames)}" placeholder="예: 스타벅스, 이디야"></label>
      <div class="row2"><label>값<input type="number" inputmode="decimal" step="any" data-f="value" value="${esc(val)}"></label>
      <label>건당 최소 결제 (원)<input type="number" inputmode="numeric" data-f="min" value="${esc(b.min || '')}"></label></div>
      <div class="row2"><label>건당 최대 혜택 (원)<input type="number" inputmode="numeric" data-f="txnCap" value="${esc(b.txnCap || '')}"></label>
      <label>하루 최대 혜택 (원)<input type="number" inputmode="numeric" data-f="dayCap" value="${esc(b.dayCap === undefined ? '' : b.dayCap)}"></label></div>
      <div class="row2"><label>월 최대 혜택 (원, 구간별은 쉼표)<input type="text" data-f="cap" value="${esc(Array.isArray(b.cap) ? b.cap.join(',') : (b.cap || ''))}" placeholder="예: 5000 또는 0,5000,10000"></label>
      <label>필요한 실적 구간<select data-f="tierMin">${tiers.map((t, i) => `<option value="${i}"${(b.tierMin || 0) === i ? ' selected' : ''}>${t ? (t / 10000) + '만원 이상' : '조건 없음'}</option>`).join('')}</select></label></div>
      <div class="row2"><label>결제 방식<select data-f="ch"><option value="">모두</option><option value="off"${b.ch === 'off' ? ' selected' : ''}>오프라인만</option><option value="on"${b.ch === 'on' ? ' selected' : ''}>온라인만</option></select></label>
      <label>결제 수단 조건<select data-f="via"><option value="">조건 없음</option>${VIA.slice(3).map(([v, n]) => `<option value="${v}"${(b.via || [])[0] === v ? ' selected' : ''}>${n}로 결제 시</option>`).join('')}</select></label></div>
      <label class="tg"><input type="checkbox" data-f="stack"${b.stack ? ' checked' : ''}>다른 혜택과 중복 적용 (추가 할인)</label>
    </div>`;
  }
  function openCardEditor(card, o) {
    o = o || {};
    const c = card ? JSON.parse(JSON.stringify(card)) : { id: 'c_' + uid(), custom: true, issuer: '', name: o.name || '', type: 'credit', fee: 0, tiers: [0], benefits: [] };
    const gcap = c.groups && c.groups.all ? (Array.isArray(c.groups.all.cap) ? c.groups.all.cap.join(',') : c.groups.all.cap) : '';
    dialog(`<div class="dlg-h"><h3>${card ? '카드 수정' : '카드 직접 입력'}</h3><button class="x" value="close" aria-label="닫기">×</button></div>
      <div class="row2"><label>카드 이름<input type="text" id="e_name" value="${esc(c.name)}" required></label><label>카드사<input type="text" id="e_iss" value="${esc(c.issuer)}"></label></div>
      <div class="row2"><label>종류<select id="e_type">${[['credit', '신용'], ['check', '체크'], ['prepaid', '선불']].map(([v, n]) => `<option value="${v}"${c.type === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label><label>연회비 (원)<input type="number" id="e_fee" value="${esc(c.fee || 0)}"></label></div>
      <label>전월실적 구간 (만원, 쉼표로)<input type="text" id="e_tiers" value="${esc(c.tiers.map(t => t / 10000).join(','))}" placeholder="예: 0,30,50,100"></label>
      <label>카드 전체 월 통합 한도 (원, 구간별은 쉼표, 없으면 비움)<input type="text" id="e_gcap" value="${esc(gcap)}" placeholder="예: 0,10000,20000"></label>
      <h3>혜택</h3><div id="bens" class="stack">${(c.benefits || []).map(b => benRow(b, c)).join('')}</div>
      <button class="btn ghost" type="button" id="addben">+ 혜택 추가</button>
      <p class="small">상품설명서의 할인율과 한도를 그대로 옮겨 적어 주세요. 입력한 카드는 이 휴대폰에만 저장돼요.</p>
      <div class="btns"><button class="btn" type="button" id="e_save">저장</button><button class="btn ghost" value="close">취소</button></div>`, f => {
      const curTiers = () => { const t = $('#e_tiers').value.split(',').map(x => Math.round(parseFloat(x) * 10000)).filter(x => !isNaN(x)); if (!t.length || t[0] !== 0) t.unshift(0); return t; };
      const tierOpts = (t, sel) => t.map((v, i) => `<option value="${i}"${i === sel ? ' selected' : ''}>${v ? (v / 10000) + '만원 이상' : '조건 없음'}</option>`).join('');
      $('#e_tiers').addEventListener('input', () => { const t = curTiers(); document.querySelectorAll('#bens [data-f="tierMin"]').forEach(s => { const v = Math.min(+s.value || 0, t.length - 1); s.innerHTML = tierOpts(t, v); }); });
      $('#addben').addEventListener('click', () => { $('#bens').insertAdjacentHTML('beforeend', benRow(null, { tiers: curTiers() })); });
      f.addEventListener('click', e => { const x = e.target.closest('[data-rmben]'); if (x) x.closest('.ben').remove(); });
      $('#e_save').addEventListener('click', () => {
        const num = v => { const n = parseFloat(v); return isNaN(n) ? undefined : n; };
        const list = s => String(s || '').split(',').map(x => x.trim()).filter(Boolean);
        c.name = $('#e_name').value.trim(); if (!c.name) { toast('카드 이름을 넣어 주세요'); return; }
        c.issuer = $('#e_iss').value.trim(); c.type = $('#e_type').value; c.fee = num($('#e_fee').value) || 0;
        c.tiers = list($('#e_tiers').value).map(x => Math.round(parseFloat(x) * 10000)).filter(x => !isNaN(x)); if (!c.tiers.length || c.tiers[0] !== 0) c.tiers.unshift(0);
        const g = list($('#e_gcap').value).map(Number);
        if (g.length) c.groups = { all: { label: '월 통합 한도', cap: g.length === 1 ? g[0] : g } }; else delete c.groups;
        c.benefits = [...document.querySelectorAll('#bens .ben')].map((el, i) => {
          const q = k => el.querySelector('[data-f="' + k + '"]');
          const kind = q('kind').value, tgt = q('tgt').value;
          const b = { id: 'b' + i, label: q('label').value.trim() || '혜택 ' + (i + 1), kind, match: {} };
          const v = num(q('value').value) || 0; b.value = kind === 'rate' ? v / 100 : v;
          if (tgt === 'all') b.match.all = true;
          else if (tgt === 'c') b.match.cats = [...q('cats').querySelectorAll('input:checked')].map(x => x.value);
          else b.match.merchants = list(q('merchants').value).map(n => { const m = E.findMerchant(n, allMerchants()); return m ? m.id : null; }).filter(Boolean);
          for (const k of ['min', 'txnCap', 'dayCap']) { const n = num(q(k).value); if (n !== undefined) b[k] = n; }
          const cap = list(q('cap').value).map(Number); if (cap.length) b.cap = cap.length === 1 ? cap[0] : cap;
          const tm = +q('tierMin').value; if (tm) b.tierMin = tm;
          if (q('ch').value) b.ch = q('ch').value;
          if (q('via').value) b.via = [q('via').value];
          if (q('stack').checked) b.stack = true;
          if (c.groups) b.group = 'all';
          return b;
        });
        const i = S.customCards.findIndex(x => x.id === c.id);
        if (i >= 0) S.customCards[i] = c; else { S.customCards.push(c); S.owned.push({ uid: uid(), cardId: c.id, tier: Math.min(1, c.tiers.length - 1), opts: {} }); }
        save(); closeDlg(); toast('저장했어요'); render(); if (o.after) o.after();
      });
    });
  }
  function shareCard(id) {
    const c = cardOf(id);
    dialog(`<div class="dlg-h"><h3>공유 코드</h3><button class="x" value="close" aria-label="닫기">×</button></div>
      <p class="small">아래 내용을 복사해서 다른 사람에게 보내면 ‘공유 코드 붙여넣기’로 같은 카드를 추가할 수 있어요.</p>
      <textarea id="sh" readonly>${esc(JSON.stringify({ format: 'cardpick-card', card: c }))}</textarea>
      <button class="btn" type="button" id="cp">복사</button>`, () => {
      $('#cp').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('#sh').value); toast('복사했어요'); } catch (e) { $('#sh').select(); toast('길게 눌러 복사해 주세요'); } });
    });
  }
  function importCard() {
    dialog(`<div class="dlg-h"><h3>공유 코드 붙여넣기</h3><button class="x" value="close" aria-label="닫기">×</button></div>
      <textarea id="imp" placeholder='{"format":"cardpick-card", ...}'></textarea><button class="btn" type="button" id="go">추가</button>`, () => {
      $('#go').addEventListener('click', () => {
        try {
          const o = JSON.parse($('#imp').value);
          const c = o.card || o;
          if (!c.name || !Array.isArray(c.benefits || [])) throw new Error();
          c.id = 'c_' + uid(); c.custom = true; c.tiers = c.tiers || [0];
          S.customCards.push(c); S.owned.push({ uid: uid(), cardId: c.id, tier: 0, opts: {} });
          save(); closeDlg(); toast(c.name + ' 추가'); render();
        } catch (e) { toast('코드 형식이 맞지 않아요'); }
      });
    });
  }
  function addEvent(instUid) {
    const today = localISO(new Date()).slice(0, 10);
    dialog(`<div class="dlg-h"><h3>카드 이벤트 추가</h3><button class="x" value="close" aria-label="닫기">×</button></div>
      <label>이벤트 이름<input type="text" id="ev_l" placeholder="예: 15만원 쓰면 16만원 캐시백"></label>
      <div class="row2"><label>목표 사용액 (원)<input type="number" id="ev_g" value="150000"></label><label>받는 혜택 (원)<input type="number" id="ev_r" value="0"></label></div>
      <div class="row2"><label>시작일<input type="text" id="ev_s" value="${today}"></label><label>종료일<input type="text" id="ev_u" value="${today}"></label></div>
      <label>앱 밖에서 이미 쓴 금액 (원)<input type="number" id="ev_used" value="0"></label>
      <button class="btn" type="button" id="ev_ok">저장</button>`, () => {
      $('#ev_ok').addEventListener('click', () => {
        const inst = S.owned.find(i => i.uid === instUid);
        inst.events = inst.events || [];
        inst.events.push({ id: uid(), label: $('#ev_l').value || '이벤트', goal: +$('#ev_g').value || 0, reward: +$('#ev_r').value || 0, start: $('#ev_s').value, until: $('#ev_u').value, used: +$('#ev_used').value || 0 });
        save(); closeDlg(); render();
      });
    });
  }

  /* ---------- 기록 ---------- */
  function renderLedger() {
    const now = new Date(), y = now.getFullYear(), mo = now.getMonth();
    const month = S.ledger.filter(e => { const t = new Date(e.ts); return t.getFullYear() === y && t.getMonth() === mo; }).sort((a, b) => b.ts - a.ts);
    const by = {};
    for (const e of month) { by[e.name] = by[e.name] || { a: 0, b: 0 }; by[e.name].a += e.amount; by[e.name].b += e.benefit || 0; }
    const sum = Object.entries(by).map(([n, v]) => `<div class="item"><span>${esc(n)}<br><span class="small">사용 ${won(v.a)}</span></span><b>혜택 ${won(v.b)}</b></div>`).join('');
    const list = month.map(e => `<div class="item"><span>${esc(e.mname)} · ${won(e.amount)}<br><span class="small">${esc(e.name)} · ${new Date(e.ts).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · 혜택 ${won(e.benefit || 0)}</span></span><button class="btn warn sm" data-delrec="${esc(e.id)}">삭제</button></div>`).join('');
    $('#view').innerHTML = `
      <p class="muted">${mo + 1}월 결제 기록이에요. 기록이 쌓이면 카드별 월 한도·하루 횟수를 자동으로 반영해요.</p>
      <h2>카드별 합계</h2><div class="list">${sum || '<p class="empty">이번 달 기록이 없어요. 추천 화면에서 ‘결제 기록’을 눌러 보세요.</p>'}</div>
      <div class="btns" style="margin-top:10px"><button class="btn ghost sm" data-act="auto-tier">지난달 기록으로 실적 구간 맞추기</button></div>
      <h2>내역</h2><div class="list">${list}</div>`;
  }
  function autoTier() {
    let n = 0;
    for (const inst of S.owned) {
      const c = cardOf(inst.cardId); if (!c || (c.tiers || []).length < 2) continue;
      const last = E.usageOf(S.ledger, inst.uid, new Date()).lastSpent;
      if (!last) continue;
      let t = 0; c.tiers.forEach((v, i) => { if (last >= v) t = i; });
      inst.tier = t; n++;
    }
    save(); toast(n ? n + '장의 실적 구간을 맞췄어요' : '지난달 기록이 없어요');
  }

  /* ---------- 설정 ---------- */
  function renderSettings() {
    const t = S.settings.tax;
    const um = S.userMerchants.map(m => `<div class="item"><span>${esc(m.n)}<br><span class="small">${m.cats.map(catName).join(', ')} · 지역상품권 ${m.local === false ? '불가' : m.local ? '가능' : '모름'} · 온누리 ${m.onnuri === false ? '불가' : m.onnuri ? '가능' : '모름'}</span></span><span class="btns"><button class="btn ghost sm" data-editm="${esc(m.id)}">수정</button><button class="btn warn sm" data-delm="${esc(m.id)}">삭제</button></span></div>`).join('');
    $('#view').innerHTML = `
      <h2>정보 최신화</h2>
      <div class="panel stack"><p>카드 데이터 <b>${esc(CAT.version)}</b> (${esc(CAT.updated || '')})</p>
        <label>데이터 주소<input type="url" id="dataUrl" value="${esc(S.settings.dataUrl)}" placeholder="https://아이디.github.io/cardpick/catalog.json"></label>
        <button class="btn" data-act="update">카드 정보 최신화</button>
        <p class="small">${S.settings.lastCheck ? '마지막 확인 ' + esc(new Date(S.settings.lastCheck).toLocaleString('ko-KR')) : '운영자가 공식 공시를 보고 갱신한 데이터를 내려받아요.'}</p></div>
      <h2>연말정산</h2>
      <div class="panel stack">
        <label class="tg"><input type="checkbox" data-tax="on"${t.on ? ' checked' : ''}>추천에 연말정산 절세액 더하기</label>
        <label>내 소득세율 (지방소득세 포함)<select id="taxRate">${[[0.066, '6.6% · 과세표준 1,400만원 이하'], [0.165, '16.5% · 1,400만~5,000만원'], [0.264, '26.4% · 5,000만~8,800만원'], [0.385, '38.5% · 8,800만~1.5억원'], [0.418, '41.8% · 1.5억~3억원']].map(([v, n]) => `<option value="${v}"${t.rate === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
        <label class="tg"><input type="checkbox" data-tax="over25"${t.over25 ? ' checked' : ''}>올해 사용액이 총급여의 25%를 넘었어요</label>
        <label class="tg"><input type="checkbox" data-tax="limitLeft"${t.limitLeft ? ' checked' : ''}>기본 공제 한도가 남았어요</label>
        <label class="tg"><input type="checkbox" data-tax="u7k"${t.u7k ? ' checked' : ''}>총급여 7천만원 이하예요 (도서·공연·영화 30%)</label>
        <p class="small">공제율: 신용 15%, 체크·현금성 30%, 전통시장 40%, 대중교통 40%(2026년분). 25%까지는 신용카드 사용분이 먼저 채워져요.</p></div>
      <h2>주유 단가</h2>
      <div class="panel row2"><label>휘발유 (원/L)<input type="number" id="fuelPrice" value="${esc(S.settings.fuelPrice)}"></label><label>LPG (원/L)<input type="number" id="lpgPrice" value="${esc(S.settings.lpgPrice)}"></label></div>
      <h2>내 가맹점</h2>
      <p class="small">자주 가는 가게를 등록하면 업종과 지역상품권·온누리 사용 여부를 정확히 반영해요.</p>
      <div class="list" style="margin-top:8px">${um}</div>
      <button class="btn ghost" data-act="add-merchant" style="margin-top:8px">+ 가맹점 추가</button>
      <h2>백업 · 복원</h2>
      <div class="btns"><button class="btn ghost" data-act="backup">백업 코드 만들기</button><button class="btn ghost" data-act="restore">백업 복원</button></div>
      <h2>안내</h2>
      <details><summary>혜택 정보 안내 (면책)</summary><p>이 앱의 카드 혜택은 카드사가 공개한 상품설명서·공시를 운영자가 정리한 참고 정보예요. 카드사 사정으로 혜택이 바뀌거나 실제 적용과 다를 수 있으니, 중요한 결제 전에는 카드사 앱에서 확인해 주세요. 연말정산 금액도 예상치이며 세무 조언이 아니에요.</p></details>
      <details><summary>개인정보 처리방침</summary><p>이 앱은 회원가입이나 로그인이 없고, 보유 카드·결제 기록·설정은 모두 이 기기 안에만 저장돼요. 운영자 서버로 개인정보를 보내지 않아요. ‘카드 정보 최신화’를 누르면 카드 데이터 파일만 내려받아요. 앱을 지우면 저장된 정보도 함께 지워지니 필요하면 백업 코드를 보관해 주세요.</p></details>
      <details><summary>데이터 출처</summary><p>각 카드의 ‘혜택 보기’에 출처와 확인 날짜가 적혀 있어요. 잘못된 정보는 카드의 ‘정보 수정 요청’으로 알려 주세요.</p></details>
      <p class="small" style="margin-top:14px">카드추천 1.0.0</p>`;
  }
  function openMerchant(m) {
    const x = m ? JSON.parse(JSON.stringify(m)) : { id: 'u_' + uid(), n: '', a: [], ch: 'off', cats: [], local: null, onnuri: null };
    const tri = (k, v) => `<select id="m_${k}"><option value=""${v == null ? ' selected' : ''}>모름</option><option value="1"${v === true ? ' selected' : ''}>가능</option><option value="0"${v === false ? ' selected' : ''}>불가</option></select>`;
    dialog(`<div class="dlg-h"><h3>${m ? '가맹점 수정' : '가맹점 추가'}</h3><button class="x" value="close" aria-label="닫기">×</button></div>
      <label>가게 이름<input type="text" id="m_n" value="${esc(x.n)}"></label>
      <label>다른 이름 (쉼표로)<input type="text" id="m_a" value="${esc((x.a || []).join(', '))}"></label>
      <label>결제 방식<select id="m_ch"><option value="off"${x.ch === 'off' ? ' selected' : ''}>오프라인</option><option value="on"${x.ch === 'on' ? ' selected' : ''}>온라인</option></select></label>
      <p style="font-weight:500">업종</p><div class="catbox" id="m_cats">${Object.keys(CAT.categories).map(c => `<label><input type="checkbox" value="${c}"${x.cats.includes(c) ? ' checked' : ''}>${esc(CAT.categories[c])}</label>`).join('')}</div>
      <div class="row2"><label>지역상품권${tri('local', x.local)}</label><label>온누리${tri('onnuri', x.onnuri)}</label></div>
      <button class="btn" type="button" id="m_ok">저장</button>`, () => {
      $('#m_ok').addEventListener('click', () => {
        x.n = $('#m_n').value.trim(); if (!x.n) { toast('가게 이름을 넣어 주세요'); return; }
        x.a = $('#m_a').value.split(',').map(s => s.trim()).filter(Boolean);
        x.ch = $('#m_ch').value;
        x.cats = [...document.querySelectorAll('#m_cats input:checked')].map(i => i.value); if (!x.cats.length) x.cats = ['etc'];
        const tv = v => v === '' ? null : v === '1';
        x.local = tv($('#m_local').value); x.onnuri = tv($('#m_onnuri').value);
        const tax = x.cats.includes('market') ? 'market' : x.cats.includes('transit') ? 'transit' : (x.cats.some(c => ['book', 'movie', 'ticket'].includes(c)) ? 'culture' : undefined);
        if (tax) x.tax = tax; else delete x.tax;
        const i = S.userMerchants.findIndex(u => u.id === x.id);
        if (i >= 0) S.userMerchants[i] = x; else S.userMerchants.push(x);
        save(); closeDlg(); render();
      });
    });
  }
  function backup() {
    const data = JSON.stringify(Object.assign({ format: 'cardpick-backup', version: 1 }, { owned: S.owned, customCards: S.customCards, userMerchants: S.userMerchants, merchantFlags: S.merchantFlags, ledger: S.ledger, settings: S.settings }));
    dialog(`<div class="dlg-h"><h3>백업 코드</h3><button class="x" value="close" aria-label="닫기">×</button></div>
      <p class="small">이 코드를 메모 앱 등에 보관했다가 새 휴대폰에서 ‘백업 복원’에 붙여넣으면 그대로 옮겨져요.</p>
      <textarea id="bk" readonly>${esc(data)}</textarea><button class="btn" type="button" id="cp">복사</button>`, () => {
      $('#cp').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('#bk').value); toast('복사했어요'); } catch (e) { $('#bk').select(); toast('길게 눌러 복사해 주세요'); } });
    });
  }
  function restore() {
    dialog(`<div class="dlg-h"><h3>백업 복원</h3><button class="x" value="close" aria-label="닫기">×</button></div>
      <p class="small">백업 코드(또는 받은 설정 파일 내용)를 붙여넣으세요. 지금 설정은 백업 내용으로 바뀌어요.</p>
      <textarea id="rs"></textarea><button class="btn" type="button" id="go">복원</button>`, () => {
      $('#go').addEventListener('click', () => {
        try {
          const o = JSON.parse($('#rs').value);
          if (o.format !== 'cardpick-backup') throw new Error();
          S = merge(JSON.parse(JSON.stringify(DEFAULTS)), o); delete S.format; delete S.version;
          save(); closeDlg(); toast('복원했어요'); setTab('home');
        } catch (e) { toast('백업 코드 형식이 맞지 않아요'); }
      });
    });
  }

  /* ---------- 대화상자 ---------- */
  function dialog(html, init) {
    const d = $('#dlg'), f = $('#dlgForm');
    f.innerHTML = html;
    const nf = f.cloneNode(true); f.replaceWith(nf); nf.id = 'dlgForm';
    nf.addEventListener('submit', ev => { if (!ev.submitter || ev.submitter.value !== 'close') ev.preventDefault(); });
    if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
    if (init) init(nf);
  }
  function closeDlg() { const d = $('#dlg'); if (d.open) d.close(); }

  /* ---------- 이벤트 ---------- */
  document.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); });
  $('#view').addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'q') { ui.q = t.value; ui.chAuto = true; calc(); }
    else if (t.id === 'amt') { ui.amount = t.value; calc(); }
    else if (t.id === 'when') { ui.time = t.value || null; calc(); }
  });
  $('#view').addEventListener('change', e => {
    const t = e.target, d = t.dataset;
    if (t.id === 'via') { ui.via = t.value; calc(); return; }
    if (d.tier) { S.owned.find(i => i.uid === d.tier).tier = +t.value; save(); return; }
    if (d.opt) { const i = S.owned.find(x => x.uid === d.opt); i.opts = i.opts || {}; i.opts[d.g] = t.value; save(); render(); return; }
    if (t.id === 'kpass') { S.settings.kpass = t.value; save(); return; }
    if (t.id === 'kpassRate') { S.settings.kpassRate = +t.value; save(); return; }
    if (d.pm) { const c = S.settings[d.pm]; c[d.k] = t.type === 'checkbox' ? t.checked : ((d.k === 'rate' || d.k === 'marketRate') ? (+t.value || 0) / 100 : t.value); save(); return; }
    if (d.tax) { S.settings.tax[d.tax] = t.checked; save(); return; }
    if (t.id === 'taxRate') { S.settings.tax.rate = +t.value; save(); return; }
    if (t.id === 'fuelPrice' || t.id === 'lpgPrice') { S.settings[t.id] = +t.value || 0; save(); return; }
    if (t.id === 'dataUrl') { S.settings.dataUrl = t.value.trim(); save(); }
  });
  $('#view').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.q) { ui.q = d.q; ui.chAuto = true; $('#q').value = d.q; calc(); }
    else if (d.ch) { ui.ch = d.ch; ui.chAuto = false; document.querySelectorAll('[data-ch]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.ch === ui.ch))); calc(); }
    else if (d.rec) record(d.rec);
    else if (d.store) storeCheck(d.store, d.val === '1');
    else if (d.del) { if (window.confirm ? confirm('이 카드를 목록에서 뺄까요?') : true) { S.owned = S.owned.filter(i => i.uid !== d.del); save(); render(); } }
    else if (d.addev) addEvent(d.addev);
    else if (d.delev) { const [u, id] = d.delev.split('|'); const i = S.owned.find(x => x.uid === u); i.events = (i.events || []).filter(v => v.id !== id); save(); render(); }
    else if (d.editcard) openCardEditor(cardOf(d.editcard));
    else if (d.share) shareCard(d.share);
    else if (d.report) { const c = cardOf(d.report); const base = S.settings.reportUrl || ''; if (base) window.open(base + (base.includes('?') ? '&' : '?') + 'title=' + encodeURIComponent('[정보 수정] ' + c.name), '_blank'); else toast('설정 > 데이터 주소 운영자에게 알려 주세요: ' + c.name); }
    else if (d.delrec) { S.ledger = S.ledger.filter(x => x.id !== d.delrec); save(); render(); }
    else if (d.editm) openMerchant(S.userMerchants.find(m => m.id === d.editm));
    else if (d.delm) { S.userMerchants = S.userMerchants.filter(m => m.id !== d.delm); save(); render(); }
    else if (d.act) ({ 'go-cards': () => setTab('cards'), 'add-card': openAddCard, 'new-card': () => openCardEditor(null), 'import-card': importCard, update: updateCatalog, backup, restore, 'add-merchant': () => openMerchant(null), 'auto-tier': autoTier })[d.act]();
  });

  /* ---------- 시작 ---------- */
  (async function start() {
    await loadCatalog();
    if (!S.settings.dataUrl && CAT.dataUrl) S.settings.dataUrl = CAT.dataUrl;
    if (!S.settings.reportUrl && CAT.reportUrl) S.settings.reportUrl = CAT.reportUrl;
    setTab('home');
    if (!window.Capacitor && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  })();
})();
