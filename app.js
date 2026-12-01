(() => {
  'use strict';

  // ---------- 常數 ----------
  const KEY = 'lc-state-v1';
  const STATS = ['hp', 'mp', 'money'];
  const LABEL = { hp: 'HP', mp: 'MP', money: '$' };
  const START = { hp: 40, mp: 15, money: 10 }; // 預設的起始數字（可以在「設定」改）
  const START_MIN = { hp: 1, mp: 0, money: 0 };
  const START_MAX = 999;
  const PAY_ORDER = ['money', 'mp', 'hp']; // 付錢時扣的順序
  const MAX_HISTORY = 100;
  const NAME_MAX = 10;
  const DEFAULT_NAMES = ['玩家 1', '玩家 2'];
  const COLOR = { ink: '#2B2E36', red: '#D9534F', shade: '#D8D0C4', panel: '#F5EFE6' };

  // ---------- 狀態 ----------
  const isCount = (n) => Number.isInteger(n) && n >= 0;

  function freshPlayers(names) {
    return [0, 1].map((i) => ({ name: names[i], ...START }));
  }

  function defaultState() {
    return {
      v: 1,
      players: freshPlayers(DEFAULT_NAMES),
      round: 1,
      first: 0,       // 先手玩家（0 = 玩家 1，1 = 玩家 2）
      layout: 'tb',   // 'tb' 上下、'lr' 左右
      started: false, // 是否已經選過先手
      settings: { ...START }, // 新遊戲的起始 HP / MP / $
      history: [],
      // 以後的「狀態」「守護神」等功能可以加在這裡
    };
  }

  function validSnap(s) {
    return s && Array.isArray(s.p) && s.p.length === 2 &&
      s.p.every((a) => Array.isArray(a) && a.length === 3 && a.every(isCount)) &&
      Number.isInteger(s.round) && s.round >= 1 && (s.first === 0 || s.first === 1);
  }

  function load() {
    const d = defaultState();
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (!s || !Array.isArray(s.players) || s.players.length !== 2) return d;
      const players = s.players.map((p, i) => {
        const out = { name: typeof p.name === 'string' && p.name.trim() ? p.name.slice(0, NAME_MAX) : DEFAULT_NAMES[i] };
        for (const k of STATS) out[k] = isCount(p[k]) ? p[k] : START[k];
        return out;
      });
      const settings = {};
      for (const k of STATS) {
        const v = s.settings && s.settings[k];
        settings[k] = Number.isInteger(v) && v >= START_MIN[k] && v <= START_MAX ? v : START[k];
      }
      return {
        ...d,
        players,
        round: Number.isInteger(s.round) && s.round >= 1 ? s.round : 1,
        first: s.first === 1 ? 1 : 0,
        layout: s.layout === 'lr' ? 'lr' : 'tb',
        started: !!s.started,
        settings,
        history: Array.isArray(s.history) ? s.history.filter(validSnap).slice(-MAX_HISTORY) : [],
      };
    } catch (e) {
      return d;
    }
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      // 存不了也照樣可以玩
    }
  }

  let state = load();

  function snapshot() {
    return {
      p: state.players.map((p) => STATS.map((k) => p[k])),
      round: state.round,
      first: state.first,
    };
  }

  function restore(s) {
    state.players.forEach((p, i) => STATS.forEach((k, j) => { p[k] = s.p[i][j]; }));
    state.round = s.round;
    state.first = s.first;
  }

  /** 改變遊戲數字：先存一份歷史，再改。沒有真的改到就不存。 */
  function commit(mutate) {
    const before = snapshot();
    mutate();
    if (JSON.stringify(before) === JSON.stringify(snapshot())) return false;
    state.history.push(before);
    if (state.history.length > MAX_HISTORY) state.history.splice(0, state.history.length - MAX_HISTORY);
    save();
    render();
    return true;
  }

  function undo() {
    const s = state.history.pop();
    if (!s) return;
    restore(s);
    hideFlip();
    save();
    render();
  }

  // ---------- 規則 ----------
  const other = (i) => 1 - i;
  const nameOf = (i) => state.players[i].name;

  /** 第 roundEnd 輪結束時誰翻地點：第 k 次翻，k 單數後手翻，雙數先手翻。 */
  function flipperAt(roundEnd) {
    const k = roundEnd / 3;
    return k % 2 === 1 ? other(state.first) : state.first;
  }
  const nextFlipRound = () => Math.ceil(state.round / 3) * 3;

  function payPlan(payer, price) {
    let left = price;
    const take = { money: 0, mp: 0, hp: 0 };
    for (const k of PAY_ORDER) {
      take[k] = Math.min(payer[k], left);
      left -= take[k];
    }
    return take;
  }

  const exchangeMax = (p, from) => (from === 'hp' ? Math.max(0, p.hp - 1) : p[from]);

  // ---------- 像素圖 ----------
  function gridSVG(rows, colors) {
    let r = '';
    rows.forEach((row, y) => [...row].forEach((ch, x) => {
      if (colors[ch]) r += `<rect x="${x}" y="${y}" width="1" height="1" fill="${colors[ch]}"/>`;
    }));
    return `<svg viewBox="0 0 ${rows[0].length} ${rows.length}" shape-rendering="crispEdges" aria-hidden="true">${r}</svg>`;
  }

  const ICONS = {
    undo: [
      '..........',
      '...#......',
      '..##......',
      '.#######..',
      '..##....#.',
      '...#....#.',
      '........#.',
      '..######..',
      '..........',
      '..........',
    ],
    next: [
      '..........',
      '.#.....##.',
      '.##....##.',
      '.###...##.',
      '.####..##.',
      '.####..##.',
      '.###...##.',
      '.##....##.',
      '.#.....##.',
      '..........',
    ],
    menu: [
      '..........',
      '..........',
      '..........',
      '..........',
      '.##.##.##.',
      '.##.##.##.',
      '..........',
      '..........',
      '..........',
      '..........',
    ],
  };

  /** 像素骰子：1 和 4 的點是紅色（台灣骰子）。 */
  function dieSVG(n) {
    const L = 3, C = 8, R = 13;
    const PIPS = {
      1: [],
      2: [[L, L], [R, R]],
      3: [[L, L], [C, C], [R, R]],
      4: [[L, L], [R, L], [L, R], [R, R]],
      5: [[L, L], [R, L], [C, C], [L, R], [R, R]],
      6: [[L, L], [R, L], [L, C], [R, C], [L, R], [R, R]],
    };
    const pip = n === 1 || n === 4 ? COLOR.red : COLOR.ink;
    let r = '';
    const rect = (x, y, w, h, f) => { r += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"/>`; };
    rect(1, 19, 19, 1, 'rgba(0,0,0,.35)');
    rect(19, 1, 1, 19, 'rgba(0,0,0,.35)');
    rect(1, 0, 17, 1, COLOR.ink);
    rect(1, 18, 17, 1, COLOR.ink);
    rect(0, 1, 1, 17, COLOR.ink);
    rect(18, 1, 1, 17, COLOR.ink);
    rect(1, 1, 17, 17, '#fff');
    rect(1, 17, 17, 1, COLOR.shade);
    rect(17, 1, 1, 17, COLOR.shade);
    if (n === 1) rect(7, 7, 5, 5, pip);
    for (const [x, y] of PIPS[n]) rect(x, y, 3, 3, pip);
    return `<svg viewBox="0 0 20 20" shape-rendering="crispEdges" aria-hidden="true">${r}</svg>`;
  }

  document.querySelectorAll('[data-icon]').forEach((el) => {
    const k = el.dataset.icon;
    el.innerHTML = k === 'die' ? dieSVG(4) : gridSVG(ICONS[k], { '#': COLOR.ink });
  });

  // ---------- 小工具 ----------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  function stepper(value, attr) {
    return ['-5', '-1'].map((d) => `<button class="seg" data-${attr}="${d}">${d}</button>`).join('') +
      `<span class="qty">${value}</span>` +
      ['1', '5'].map((d) => `<button class="seg" data-${attr}="${d}">+${d}</button>`).join('');
  }

  // ---------- 建立兩個玩家的面板 ----------
  const tpl = document.getElementById('panel-tpl');
  const panels = [0, 1].map((i) => {
    const el = tpl.content.firstElementChild.cloneNode(true);
    el.dataset.p = String(i);
    document.querySelector(`.slot[data-slot="${i}"]`).appendChild(el);
    const vals = {};
    for (const k of STATS) vals[k] = el.querySelector(`.stat[data-stat="${k}"] .val`);
    return {
      el,
      vals,
      name: el.querySelector('.name'),
      round: el.querySelector('.p-round'),
      hint: el.querySelector('.p-hint'),
      result: el.querySelector('.result'),
      resultText: el.querySelector('.result-text'),
      flip: el.querySelector('.flip'),
      flipWho: el.querySelector('.flip-who'),
      modal: el.querySelector('.pmodal'),
      dialog: el.querySelector('.pmodal .dialog'),
    };
  });

  panels.forEach((P, i) => {
    P.el.querySelector('.stats').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-d]');
      if (!b) return;
      const k = b.closest('.stat').dataset.stat;
      const d = Number(b.dataset.d);
      commit(() => { state.players[i][k] = Math.max(0, state.players[i][k] + d); });
    });

    P.el.querySelector('[data-act="exchange"]').addEventListener('click', () => openExchange(i));
    P.el.querySelector('[data-act="pay"]').addEventListener('click', () => openPay(i));

    // 改名（不記進「上一步」）
    const commitName = () => {
      const v = P.name.value.trim().slice(0, NAME_MAX);
      state.players[i].name = v || DEFAULT_NAMES[i];
      save();
      render();
    };
    P.name.addEventListener('change', commitName);
    P.name.addEventListener('blur', commitName);
    P.name.addEventListener('keydown', (e) => { if (e.key === 'Enter') P.name.blur(); });

    P.flip.addEventListener('click', hideFlip);
  });

  // ---------- 畫面更新 ----------
  const midRound = document.getElementById('mid-round');
  const midHint = document.getElementById('mid-hint');
  const undoBtn = document.querySelector('[data-act="undo"]');
  let lastVals = null;

  function render() {
    document.body.classList.toggle('layout-tb', state.layout === 'tb');
    document.body.classList.toggle('layout-lr', state.layout === 'lr');

    const R = nextFlipRound();
    const roundText = `第 ${state.round} 輪`;
    const hintText = `第 ${R} 輪結束：${nameOf(flipperAt(R))} 翻地點`;
    midRound.textContent = roundText;
    midHint.textContent = hintText;
    undoBtn.disabled = state.history.length === 0;

    panels.forEach((P, i) => {
      const p = state.players[i];
      for (const k of STATS) {
        const el = P.vals[k];
        el.textContent = String(p[k]);
        if (lastVals && lastVals[i][k] !== p[k]) {
          el.classList.remove('bump');
          void el.offsetWidth; // 重新觸發動畫
          el.classList.add('bump');
        }
      }
      if (document.activeElement !== P.name) P.name.value = p.name;
      P.round.textContent = roundText;
      P.hint.textContent = hintText;

      const lose = p.hp === 0;
      const win = !lose && state.players[other(i)].hp === 0;
      P.result.classList.toggle('hidden', !lose && !win);
      P.result.classList.toggle('lose', lose);
      P.result.classList.toggle('win', win);
      P.resultText.textContent = lose ? '落敗' : win ? '勝利！' : '';
    });

    lastVals = state.players.map((p) => ({ ...p }));
  }

  // ---------- 下一輪 / 翻地點 ----------
  function nextRound() {
    commit(() => { state.round += 1; });
    const done = state.round - 1;
    if (done % 3 === 0) showFlip(flipperAt(done));
  }

  function showFlip(who) {
    panels.forEach((P) => {
      P.flipWho.textContent = `輪到 ${nameOf(who)}`;
      P.flip.classList.remove('hidden');
    });
  }

  function hideFlip() {
    panels.forEach((P) => P.flip.classList.add('hidden'));
  }

  // ---------- 兌換 ----------
  function openExchange(i) {
    const P = panels[i];
    const p = state.players[i];
    const st = { from: STATS.find((k) => exchangeMax(p, k) > 0) || 'money', to: null, n: 1 };
    st.to = STATS.find((k) => k !== st.from);

    const draw = () => {
      const max = exchangeMax(p, st.from);
      st.n = clamp(st.n, Math.min(1, max), max);
      const a = p[st.from];
      const b = p[st.to];
      P.dialog.innerHTML = `
        <h2>兌換</h2>
        <div class="opt-row"><span class="k">從</span>${STATS.map((k) =>
          `<button class="seg ${st.from === k ? 'on' : ''}" data-from="${k}">${LABEL[k]}</button>`).join('')}</div>
        <div class="opt-row"><span class="k">換成</span>${STATS.map((k) =>
          `<button class="seg ${st.to === k ? 'on' : ''}" data-to="${k}" ${k === st.from ? 'disabled' : ''}>${LABEL[k]}</button>`).join('')}</div>
        <div class="opt-row"><span class="k">數量</span>${stepper(st.n, 'n')}</div>
        ${max < 1
          ? `<div class="warn">${st.from === 'hp' ? 'HP 最少要留 1，不能兌換' : `沒有 ${LABEL[st.from]} 可以兌換`}</div>`
          : `<div class="preview">${LABEL[st.from]} ${a} → ${a - st.n}，${LABEL[st.to]} ${b} → ${b + st.n}${st.from === 'hp' ? ' <span class="note">（HP 最少留 1）</span>' : ''}</div>`}
        <div class="actions">
          <button class="btn" data-x="cancel">取消</button>
          <button class="btn primary" data-x="ok" ${max < 1 ? 'disabled' : ''}>確定</button>
        </div>`;
    };

    P.dialog.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      if (b.dataset.from) {
        st.from = b.dataset.from;
        if (st.to === st.from) st.to = STATS.find((k) => k !== st.from);
      } else if (b.dataset.to) {
        st.to = b.dataset.to;
      } else if (b.dataset.n) {
        st.n += Number(b.dataset.n);
      } else if (b.dataset.x === 'cancel') {
        return closeModal(i);
      } else if (b.dataset.x === 'ok') {
        const n = st.n;
        commit(() => { p[st.from] -= n; p[st.to] += n; });
        return closeModal(i);
      }
      draw();
    };

    draw();
    P.modal.classList.remove('hidden');
  }

  // ---------- 付錢 ----------
  function openPay(i) {
    const P = panels[i];
    const payer = state.players[i];
    const payee = state.players[other(i)];
    let price = 3;

    const draw = () => {
      const plan = payPlan(payer, price);
      const parts = PAY_ORDER.filter((k) => plan[k] > 0).map((k) => `${LABEL[k]} ${plan[k]}`).join(' + ') || '（沒有可以付的）';
      const hpZero = payer.hp - plan.hp === 0;
      P.dialog.innerHTML = `
        <h2>付錢給 ${esc(payee.name)}</h2>
        <div class="opt-row"><span class="k">價錢</span>${stepper(price, 'price')}</div>
        <div class="preview">你付：${parts}</div>
        <div class="preview">對方收到：$ ${price}</div>
        ${hpZero ? '<div class="warn">付完 HP 會變 0</div>' : ''}
        <div class="actions">
          <button class="btn" data-x="cancel">取消</button>
          <button class="btn primary" data-x="ok">確定</button>
        </div>`;
    };

    P.dialog.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.price) {
        price = Math.max(1, price + Number(b.dataset.price));
      } else if (b.dataset.x === 'cancel') {
        return closeModal(i);
      } else if (b.dataset.x === 'ok') {
        const plan = payPlan(payer, price);
        const total = price;
        commit(() => {
          for (const k of PAY_ORDER) payer[k] -= plan[k];
          payee.money += total; // 收錢的人全部收到 $，即使付錢的人不夠
        });
        return closeModal(i);
      }
      draw();
    };

    draw();
    P.modal.classList.remove('hidden');
  }

  function closeModal(i) {
    panels[i].modal.classList.add('hidden');
    panels[i].dialog.onclick = null;
    panels[i].dialog.innerHTML = '';
  }

  // ---------- 共用視窗（選單、確認、誰先手、骰子） ----------
  const shared = document.getElementById('shared');
  const sharedDialog = document.getElementById('shared-dialog');
  let sharedBackdropClose = false;

  function openShared(html, onClick, { backdropClose = true, bare = false } = {}) {
    sharedDialog.innerHTML = html;
    sharedDialog.classList.toggle('bare', bare);
    sharedDialog.onclick = onClick;
    sharedBackdropClose = backdropClose;
    shared.classList.remove('hidden');
  }

  function closeShared() {
    shared.classList.add('hidden');
    sharedDialog.onclick = null;
    sharedDialog.innerHTML = '';
    if (rollTimer) { clearInterval(rollTimer); rollTimer = null; }
  }

  // 只有點到深色背景才關掉。不能用 sharedDialog.contains(e.target) 判斷：
  // 按鈕的處理常會換掉視窗內容，被點的按鈕已經不在畫面上，會被誤判成點到外面。
  const sharedBackdrop = shared.querySelector('.oriented');
  shared.addEventListener('click', (e) => {
    if (sharedBackdropClose && (e.target === shared || e.target === sharedBackdrop)) closeShared();
  });

  function openMenu() {
    const lay = state.layout;
    openShared(`
      <h2>選單</h2>
      <button class="btn wide" data-m="undo" ${state.history.length ? '' : 'disabled'}>上一步（還可以退 ${state.history.length} 步）</button>
      <div class="opt-row"><span class="k">擺法</span>
        <button class="seg zh ${lay === 'tb' ? 'on' : ''}" data-m="tb"><span class="lay-ico tb"><i></i><i></i></span>上下</button>
        <button class="seg zh ${lay === 'lr' ? 'on' : ''}" data-m="lr"><span class="lay-ico lr"><i></i><i></i></span>左右</button>
      </div>
      <div class="note">上下：放在兩人中間。左右：橫放在桌子一側。</div>
      <button class="btn wide" data-m="new">新遊戲</button>
      <button class="btn wide" data-m="settings">設定</button>
      <button class="btn wide" data-m="title">回到起始畫面</button>
      <button class="btn wide" data-m="close">關閉</button>`,
    (e) => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      const m = b.dataset.m;
      if (m === 'undo') { undo(); openMenu(); }
      else if (m === 'tb' || m === 'lr') { state.layout = m; save(); render(); closeShared(); }
      else if (m === 'new') confirmNewGame();
      else if (m === 'settings') openSettings();
      else if (m === 'title') { closeShared(); showTitle(); }
      else if (m === 'close') closeShared();
    });
  }

  // ---------- 設定（起始 HP / MP / $） ----------
  function openSettings() {
    const draw = () => {
      const s = state.settings;
      const isDefault = STATS.every((k) => s[k] === START[k]);
      openShared(`
        <h2>設定</h2>
        <div class="note">新遊戲開始時的數字</div>
        ${STATS.map((k) => `
          <div class="set-row">
            <div class="set-k"><span class="chip ${k}">${LABEL[k]}</span>起始 ${LABEL[k]}</div>
            <div class="opt-row">${stepper(s[k], `set-${k}`)}</div>
          </div>`).join('')}
        <div class="note">改完後，下一場新遊戲才會用新的數字。</div>
        <button class="btn wide" data-s="reset" ${isDefault ? 'disabled' : ''}>恢復預設<span class="btn-sub">HP ${START.hp}、MP ${START.mp}、$ ${START.money}</span></button>
        <div class="actions"><button class="btn primary" data-s="done">完成</button></div>`,
      onClick);
    };
    const onClick = (e) => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      for (const k of STATS) {
        const d = b.dataset[`set${k[0].toUpperCase()}${k.slice(1)}`];
        if (d) {
          state.settings[k] = clamp(state.settings[k] + Number(d), START_MIN[k], START_MAX);
          save();
          renderTitle();
          return draw();
        }
      }
      if (b.dataset.s === 'reset') {
        state.settings = { ...START };
        save();
        renderTitle();
        draw();
      } else if (b.dataset.s === 'done') {
        closeShared();
      }
    };
    draw();
  }

  // ---------- 起始畫面 ----------
  const title = document.getElementById('title');
  document.getElementById('title-die').innerHTML = dieSVG(4);

  function renderTitle() {
    const cont = title.querySelector('[data-t="continue"]');
    cont.classList.toggle('hidden', !state.started);
    document.getElementById('title-round').textContent = `第 ${state.round} 輪`;
    title.querySelector('[data-t="new"]').classList.toggle('primary', !state.started);
    const s = state.settings;
    document.getElementById('title-start').textContent = `起始：HP ${s.hp}、MP ${s.mp}、$ ${s.money}`;
  }

  function showTitle() {
    renderTitle();
    title.classList.remove('hidden');
  }

  function hideTitle() {
    title.classList.add('hidden');
  }

  title.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-t]');
    if (!b) return;
    const t = b.dataset.t;
    if (t === 'continue') hideTitle();
    else if (t === 'new') confirmNewGame();
    else if (t === 'settings') openSettings();
  });

  function confirmNewGame() {
    if (!state.started) return askFirst(true); // 還沒開始過，不用確認
    openShared(`
      <h2>確定要重新開始嗎？</h2>
      <div class="note">所有數字和輪數都會重設（可以用「上一步」復原）。</div>
      <div class="actions">
        <button class="btn" data-c="no">取消</button>
        <button class="btn primary" data-c="yes">重新開始</button>
      </div>`,
    (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.c === 'yes') askFirst(true);
      else closeShared();
    });
  }

  function askFirst(canCancel) {
    openShared(`
      <h2>誰先手？</h2>
      <div class="actions col">
        <button class="btn" data-first="0">${esc(nameOf(0))}</button>
        <button class="btn" data-first="1">${esc(nameOf(1))}</button>
        ${canCancel ? '<button class="btn" data-first="cancel">取消</button>' : ''}
      </div>`,
    (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.first === 'cancel') return closeShared();
      const f = Number(b.dataset.first);
      hideFlip();
      commit(() => {
        state.players.forEach((p) => Object.assign(p, state.settings));
        state.round = 1;
        state.first = f;
      });
      state.started = true;
      save();
      render();
      closeShared();
      hideTitle();
    }, { backdropClose: canCancel });
  }

  let rollTimer = null;
  function rollDice() {
    openShared(`
      <div class="dice-wrap">
        <div class="die-big rolling"></div>
        <div class="note">點一下關掉</div>
      </div>`, () => closeShared(), { backdropClose: true });
    const box = sharedDialog.querySelector('.die-big');
    const roll = () => 1 + Math.floor(Math.random() * 6);
    let ticks = 0;
    box.innerHTML = dieSVG(roll());
    rollTimer = setInterval(() => {
      ticks += 1;
      box.innerHTML = dieSVG(roll());
      if (ticks >= 8) {
        clearInterval(rollTimer);
        rollTimer = null;
        box.classList.remove('rolling');
      }
    }, 70);
  }

  // ---------- 中間列 ----------
  document.getElementById('mid').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    if (act === 'undo') undo();
    else if (act === 'next') nextRound();
    else if (act === 'menu') openMenu();
    else if (act === 'dice') rollDice();
  });

  // ---------- 防誤觸 ----------
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault());

  // ---------- 螢幕不要變暗 ----------
  let wakeLock = null;
  async function keepAwake() {
    try {
      if (!('wakeLock' in navigator) || wakeLock || document.visibilityState !== 'visible') return;
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch (e) {
      wakeLock = null; // 不支援或被拒絕就算了
    }
  }
  document.addEventListener('visibilitychange', keepAwake);
  document.addEventListener('pointerdown', keepAwake, { passive: true });
  keepAwake();

  // ---------- 離線 ----------
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // ---------- 開始 ----------
  render();
  showTitle();
})();
