(function () {
  const STORAGE_KEY = 'handball_gk_pwa_v1';
  const THEME_KEY = 'handball_gk_theme';

  const ZONES = [
    { id: 1, row: 0, col: 0, label: 'أعلى يمين' },
    { id: 2, row: 0, col: 1, label: 'أعلى وسط' },
    { id: 3, row: 0, col: 2, label: 'أعلى يسار' },
    { id: 4, row: 1, col: 0, label: 'وسط يمين' },
    { id: 5, row: 1, col: 1, label: 'المنتصف' },
    { id: 6, row: 1, col: 2, label: 'وسط يسار' },
    { id: 7, row: 2, col: 0, label: 'أسفل يمين' },
    { id: 8, row: 2, col: 1, label: 'أسفل وسط' },
    { id: 9, row: 2, col: 2, label: 'أسفل يسار' }
  ];

  const SHOT_TYPES = [
    { id: '6m', label: '6 متر' },
    { id: '9m', label: '9 متر' },
    { id: 'rw', label: 'جناح أيمن' },
    { id: 'lw', label: 'جناح أيسر' },
    { id: 'fb', label: 'هجمة مرتدة' },
    { id: '7m', label: 'رمية 7م' }
  ];

  const OUTCOME_LABELS = { save: 'تصدي', goal: 'هدف', miss: 'خارج / قائم' };

  function todayISO() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function nowTime() {
    const d = new Date();
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function formatClock(totalSeconds) {
    const sec = Math.max(0, Math.floor(totalSeconds));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function parseMMSS(str) {
    const m = String(str || '').trim().match(/^(\d{1,3}):([0-5]?\d)$/);
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function defaultState() {
    const gk1 = { id: 'gk1', number: '1', name: 'أحمد علي' };
    const gk2 = { id: 'gk2', number: '12', name: 'سالم حسن' };
    return {
      currentTab: 'live',
      perspective: 'shooter',
      matchDate: todayISO(),
      opponent: '',
      goalkeepers: [gk1, gk2],
      activeGkId: gk1.id,
      activeHalf: 1,
      activeOutcome: 'save',
      activeType: '6m',
      clock: {
        halfMinutes: 30,
        baseSec: 0,
        running: false,
        startedAt: null
      },
      shots: [],
      archive: []
    };
  }

  function loadState() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const def = defaultState();
      return Object.assign(def, parsed, {
        goalkeepers: Array.isArray(parsed.goalkeepers) && parsed.goalkeepers.length ? parsed.goalkeepers : def.goalkeepers,
        clock: Object.assign(def.clock, parsed.clock || {}),
        shots: Array.isArray(parsed.shots) ? parsed.shots : [],
        archive: Array.isArray(parsed.archive) ? parsed.archive : []
      });
    } catch (e) {
      return defaultState();
    }
  }

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {}
  }

  // Theme setup
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0f172a' : '#f3f6fa');
    const btn = document.getElementById('btnThemeToggle');
    if (btn) btn.textContent = theme === 'dark' ? 'نهاري' : 'ليلي';
  }

  function initTheme() {
    let saved = null;
    try { saved = window.localStorage.getItem(THEME_KEY); } catch (e) {}
    if (!saved) {
      saved = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    applyTheme(saved);
  }

  let state = loadState();
  let selectedHeatmapZoneId = null;
  let toastTimer = null;
  let deferredInstallPrompt = null;

  function getCurrentMatchSec() {
    if (!state.clock.running || !state.clock.startedAt) {
      return Math.max(0, Math.floor(state.clock.baseSec));
    }
    return Math.max(0, Math.floor(state.clock.baseSec + (Date.now() - state.clock.startedAt) / 1000));
  }

  function toggleClock() {
    if (state.clock.running) {
      state.clock.baseSec = getCurrentMatchSec();
      state.clock.running = false;
      state.clock.startedAt = null;
    } else {
      state.clock.running = true;
      state.clock.startedAt = Date.now();
    }
    saveState();
    updateClockUI();
  }

  function shiftClock(deltaSec) {
    const next = Math.max(0, getCurrentMatchSec() + deltaSec);
    state.clock.baseSec = next;
    if (state.clock.running) state.clock.startedAt = Date.now();
    saveState();
    updateClockUI();
  }

  function setClockTo(sec) {
    state.clock.baseSec = Math.max(0, Math.floor(sec));
    if (state.clock.running) state.clock.startedAt = Date.now();
    saveState();
    updateClockUI();
  }

  function startSecondHalf() {
    const h2Start = state.clock.halfMinutes * 60;
    state.activeHalf = 2;
    state.clock.baseSec = h2Start;
    state.clock.running = false;
    state.clock.startedAt = null;
    saveState();
    showToast(`تم الانتقال لبداية الشوط الثاني (${formatClock(h2Start)})`, 'info');
    renderAll();
  }

  function updateClockUI() {
    const sec = getCurrentMatchSec();
    const formatted = formatClock(sec);
    const halfSec = state.clock.halfMinutes * 60;

    document.getElementById('btnOpenClockModal').textContent = formatted;
    document.getElementById('currentClockHint').textContent = formatted;

    const card = document.getElementById('clockCard');
    const stateLbl = document.getElementById('clockStateLabel');
    const halfLbl = document.getElementById('clockHalfLabel');
    const icon = document.getElementById('clockToggleIcon');
    const text = document.getElementById('clockToggleText');
    const endAlert = document.getElementById('clockEndAlert');

    card.classList.toggle('is-running', state.clock.running);
    stateLbl.textContent = state.clock.running ? 'شغّالة الآن' : 'متوقفة';
    icon.textContent = state.clock.running ? '⏸' : '▶';
    text.textContent = state.clock.running ? 'إيقاف' : 'تشغيل';
    halfLbl.textContent = state.activeHalf === 1 ? 'الشوط الأول' : 'الشوط الثاني';

    if (state.activeHalf === 1 && sec >= halfSec) {
      endAlert.textContent = `نهاية ش1 (${state.clock.halfMinutes}:00)`;
      endAlert.classList.remove('hidden');
    } else if (state.activeHalf === 2 && sec >= halfSec * 2) {
      endAlert.textContent = `نهاية المباراة (${state.clock.halfMinutes * 2}:00)`;
      endAlert.classList.remove('hidden');
    } else {
      endAlert.classList.add('hidden');
    }
  }

  setInterval(updateClockUI, 250);

  function getGkById(id) {
    return state.goalkeepers.find(g => g.id === id) || { id: id, number: '?', name: 'غير معروف' };
  }

  function getZoneById(id) {
    return ZONES.find(z => z.id === id) || null;
  }

  function getTypeLabel(id) {
    const t = SHOT_TYPES.find(x => x.id === id);
    return t ? t.label : id;
  }

  function orderedZones() {
    const rows = [[], [], []];
    ZONES.forEach(z => rows[z.row].push(z));
    if (state.perspective === 'gk') rows.forEach(r => r.reverse());
    return rows.flat();
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(message, outcome) {
    const toast = document.getElementById('toast');
    const dotClass = outcome === 'goal' ? 'dot-goal' : outcome === 'miss' ? 'dot-miss' : outcome === 'info' ? '' : 'dot-save';
    toast.innerHTML = `<span class="dot dot-sm ${dotClass}" style="${outcome === 'info' ? 'background:var(--primary)' : ''}"></span><span>${escapeHtml(message)}</span>`;
    toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.add('hidden'), 2200);
  }

  function calcStats(shots) {
    let saves = 0, goals = 0, misses = 0;
    for (const s of shots) {
      if (s.outcome === 'save') saves++;
      else if (s.outcome === 'goal') goals++;
      else misses++;
    }
    const onTarget = saves + goals;
    const pct = onTarget > 0 ? Math.round((saves / onTarget) * 100) : 0;
    return { saves, goals, misses, onTarget, total: shots.length, pct };
  }

  function getShotMatchLabel(s) {
    if (typeof s.matchSec === 'number') return formatClock(s.matchSec);
    return s.matchTimeLabel || s.timeLabel || '00:00';
  }

  function recordShot(zoneId, missReason) {
    const shooterEl = document.getElementById('shooterNumInput');
    const noteEl = document.getElementById('shotNoteInput');
    const outcome = missReason ? 'miss' : state.activeOutcome;
    const matchSec = getCurrentMatchSec();
    const matchTimeLabel = formatClock(matchSec);

    const shot = {
      id: uid(),
      timestamp: Date.now(),
      matchSec,
      matchTimeLabel,
      timeLabel: nowTime(),
      gkId: state.activeGkId,
      half: state.activeHalf,
      outcome,
      type: state.activeType,
      zoneId: zoneId || null,
      missReason: missReason || '',
      shooter: shooterEl ? shooterEl.value.trim() : '',
      note: noteEl ? noteEl.value.trim() : ''
    };
    state.shots.push(shot);
    if (shooterEl) shooterEl.value = '';
    if (noteEl) noteEl.value = '';
    saveState();

    // Gentle haptic feedback on supported mobile devices
    if (navigator.vibrate) {
      try { navigator.vibrate(outcome === 'goal' ? [35, 30, 35] : 20); } catch (e) {}
    }

    const zObj = zoneId ? getZoneById(zoneId) : null;
    const loc = zObj ? zObj.label : (missReason || 'خارج المرمى');
    showToast(`${matchTimeLabel} • ${OUTCOME_LABELS[outcome]} • ${loc}`, outcome);

    renderAll();

    if (zoneId) {
      const btn = document.querySelector(`#liveGoalGrid [data-zone-id="${zoneId}"]`);
      if (btn) {
        const cls = outcome === 'save' ? 'flash-save' : outcome === 'goal' ? 'flash-goal' : 'flash-miss';
        btn.classList.add(cls);
        setTimeout(() => btn.classList.remove(cls), 460);
      }
    }
  }

  function undoLastShot() {
    if (!state.shots.length) return;
    const removed = state.shots.pop();
    saveState();
    showToast(`تم التراجع: ${getShotMatchLabel(removed)} • ${OUTCOME_LABELS[removed.outcome]}`, 'info');
    renderAll();
  }

  function deleteShotById(id) {
    state.shots = state.shots.filter(s => s.id !== id);
    saveState();
    showToast('تم حذف التسديدة', 'info');
    renderAll();
  }

  function editShotMatchTime(id) {
    const s = state.shots.find(x => x.id === id);
    if (!s) return;
    const input = prompt('عدّل وقت التسديدة (مثال 14:25):', getShotMatchLabel(s));
    if (input === null) return;
    const sec = parseMMSS(input);
    if (sec === null) {
      showToast('صيغة غير صحيحة — استخدم مثال 14:25', 'miss');
      return;
    }
    s.matchSec = sec;
    s.matchTimeLabel = formatClock(sec);
    saveState();
    showToast(`تم تعديل الوقت إلى ${s.matchTimeLabel}`, 'save');
    renderAll();
  }

  function loadDemoMatch() {
    if (state.shots.length > 0 && !confirm('سيتم استبدال تسديدات المباراة الحالية ببيانات تجريبية. متابعة؟')) return;
    const gk1 = { id: 'gk1', number: '1', name: 'أحمد علي' };
    const gk2 = { id: 'gk2', number: '12', name: 'سالم حسن' };
    state.goalkeepers = [gk1, gk2];
    state.activeGkId = gk1.id;
    state.opponent = 'نادي النجمة';
    state.matchDate = todayISO();
    state.clock = { halfMinutes: 30, baseSec: 3510, running: false, startedAt: null };
    state.activeHalf = 2;

    const pattern = [
      ['gk1', 1, 78,  'save', '9m', 7, '9', ''],
      ['gk1', 1, 185, 'goal', '6m', 3, '14', ''],
      ['gk1', 1, 290, 'save', 'rw', 4, '7', ''],
      ['gk1', 1, 412, 'goal', 'fb', 9, '11', ''],
      ['gk1', 1, 520, 'miss', '9m', null, '23', 'خارج المرمى'],
      ['gk1', 1, 615, 'save', '6m', 8, '14', ''],
      ['gk1', 1, 760, 'save', '7m', 7, '9', 'تصدي بالقدم'],
      ['gk1', 1, 880, 'goal', 'lw', 1, '4', ''],
      ['gk1', 1, 1020,'save', '9m', 5, '19', ''],
      ['gk1', 1, 1140,'goal', '6m', 3, '14', ''],
      ['gk1', 1, 1265,'save', 'lw', 4, '4', ''],
      ['gk1', 1, 1380,'miss', '9m', null, '9', 'القائم / العارضة'],
      ['gk1', 1, 1465,'goal', '7m', 1, '9', ''],
      ['gk1', 1, 1550,'save', '9m', 8, '19', ''],
      ['gk1', 1, 1650,'save', 'rw', 6, '7', ''],
      ['gk1', 1, 1745,'goal', '6m', 9, '14', ''],
      ['gk1', 2, 1890,'save', '9m', 7, '23', ''],
      ['gk1', 2, 2020,'goal', 'fb', 3, '11', ''],
      ['gk1', 2, 2145,'save', '6m', 5, '14', ''],
      ['gk1', 2, 2260,'miss', 'rw', null, '7', 'خارج المرمى'],
      ['gk2', 2, 2380,'save', '7m', 9, '9', ''],
      ['gk2', 2, 2495,'goal', '6m', 1, '14', ''],
      ['gk2', 2, 2610,'save', '9m', 6, '19', ''],
      ['gk2', 2, 2740,'goal', 'lw', 3, '4', ''],
      ['gk2', 2, 2860,'save', '6m', 8, '14', ''],
      ['gk2', 2, 2985,'save', 'fb', 7, '11', ''],
      ['gk2', 2, 3110,'goal', '9m', 2, '23', ''],
      ['gk2', 2, 3230,'miss', '6m', null, '14', 'القائم / العارضة'],
      ['gk2', 2, 3360,'save', '9m', 4, '9', ''],
      ['gk2', 2, 3485,'goal', '7m', 3, '9', '']
    ];

    const baseTime = Date.now() - 3600 * 1000;
    state.shots = pattern.map((d, idx) => {
      const dt = new Date(baseTime + d[2] * 1000);
      return {
        id: uid() + idx,
        timestamp: dt.getTime(),
        matchSec: d[2],
        matchTimeLabel: formatClock(d[2]),
        timeLabel: String(dt.getHours()).padStart(2, '0') + ':' + String(dt.getMinutes()).padStart(2, '0'),
        gkId: d[0],
        half: d[1],
        outcome: d[3],
        type: d[4],
        zoneId: d[5],
        missReason: d[3] === 'miss' ? d[7] : '',
        shooter: d[6],
        note: d[3] !== 'miss' ? d[7] : ''
      };
    });

    saveState();
    showToast('تم تحميل بيانات تجريبية (30 تسديدة)', 'info');
    renderAll();
  }

  function exportCSV() {
    if (!state.shots.length) {
      showToast('لا توجد بيانات للتصدير بعد', 'miss');
      return;
    }
    const headers = ['#', 'التاريخ', 'الفريق المنافس', 'الشوط', 'دقيقة المباراة', 'الوقت الفعلي', 'رقم الحارس', 'اسم الحارس', 'نوع التسديدة', 'المنطقة', 'النتيجة', 'رقم المسدد', 'ملاحظة'];
    const rows = state.shots.map((s, i) => {
      const gk = getGkById(s.gkId);
      const z = s.zoneId ? getZoneById(s.zoneId) : null;
      const loc = z ? z.label : (s.missReason || 'خارج المرمى');
      return [
        i + 1,
        state.matchDate,
        state.opponent || 'غير محدد',
        'الشوط ' + s.half,
        getShotMatchLabel(s),
        s.timeLabel || '',
        gk.number,
        gk.name,
        getTypeLabel(s.type),
        loc,
        OUTCOME_LABELS[s.outcome],
        s.shooter || '',
        s.note || ''
      ].map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',');
    });
    const ov = calcStats(state.shots);
    const summary = [
      '',
      '"--- ملخص المباراة ---"',
      `"نسبة التصدي الإجمالية","${ov.pct}%"`,
      `"التصديات","${ov.saves}"`,
      `"الأهداف","${ov.goals}"`,
      `"على المرمى","${ov.onTarget}"`,
      `"خارج / قائم","${ov.misses}"`
    ];
    const csv = '\uFEFF' + [headers.join(','), ...rows, ...summary].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeOpp = (state.opponent || 'match').replace(/[^\u0600-\u06FFa-zA-Z0-9_-]/g, '_');
    a.download = `handball_gk_${safeOpp}_${state.matchDate}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('تم تصدير ملف CSV بنجاح', 'save');
  }

  function renderHeader() {
    document.getElementById('opponentInput').value = state.opponent;
    document.getElementById('matchDateBadge').textContent = state.matchDate;
    document.getElementById('btnUndo').disabled = state.shots.length === 0;
    document.getElementById('tabShotsCount').textContent = state.shots.length;

    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === state.currentTab);
    });
    ['live', 'analytics', 'manage'].forEach(t => {
      document.getElementById('tab-' + t).classList.toggle('hidden', state.currentTab !== t);
    });
    updateClockUI();
  }

  function renderLiveTab() {
    const activeGk = getGkById(state.activeGkId);
    const gkShots = state.shots.filter(s => s.gkId === state.activeGkId);
    const st = calcStats(gkShots);

    document.getElementById('liveSavePct').textContent = st.pct + '%';
    document.getElementById('liveGkLabel').textContent = `#${activeGk.number}`;
    document.getElementById('liveSaves').textContent = st.saves;
    document.getElementById('liveGoals').textContent = st.goals;
    document.getElementById('liveMisses').textContent = st.misses;
    document.getElementById('liveOnTarget').textContent = st.onTarget;

    document.getElementById('currentOutcomeHint').textContent = OUTCOME_LABELS[state.activeOutcome];
    document.getElementById('currentTypeHint').textContent = getTypeLabel(state.activeType);

    const isShooter = state.perspective === 'shooter';
    document.getElementById('btnTogglePerspective').textContent = isShooter ? 'منظور المسدّد ⇄' : 'منظور الحارس ⇄';
    document.getElementById('sideLabelRight').textContent = isShooter ? 'يمين المرمى' : 'يمين الحارس';
    document.getElementById('sideLabelLeft').textContent = isShooter ? 'يسار المرمى' : 'يسار الحارس';

    const gkSel = document.getElementById('gkSelector');
    gkSel.innerHTML = state.goalkeepers.map(g => {
      const gst = calcStats(state.shots.filter(s => s.gkId === g.id));
      return `
        <button type="button" data-gk-id="${escapeHtml(g.id)}" class="chip gk-pill ${g.id === state.activeGkId ? 'active' : ''}">
          <span class="tabular-nums">#${escapeHtml(g.number)}</span>
          <span>${escapeHtml(g.name)}</span>
          <span class="tabular-nums" dir="ltr" style="opacity:0.8">(${gst.onTarget ? gst.pct + '%' : '0'})</span>
        </button>
      `;
    }).join('');
    gkSel.querySelectorAll('.gk-pill').forEach(b => {
      b.addEventListener('click', () => {
        state.activeGkId = b.dataset.gkId;
        saveState();
        renderLiveTab();
      });
    });

    document.querySelectorAll('.half-btn').forEach(b => {
      b.classList.toggle('active', Number(b.dataset.half) === state.activeHalf);
    });

    document.querySelectorAll('[data-outcome]').forEach(b => {
      const out = b.dataset.outcome;
      b.classList.remove('active-save', 'active-goal', 'active-miss');
      if (out === state.activeOutcome) b.classList.add('active-' + out);
    });

    const typeGrid = document.getElementById('shotTypeGrid');
    typeGrid.innerHTML = SHOT_TYPES.map(t =>
      `<button type="button" data-type-id="${t.id}" class="chip type-chip ${t.id === state.activeType ? 'active' : ''}">${t.label}</button>`
    ).join('');
    typeGrid.querySelectorAll('.type-chip').forEach(b => {
      b.addEventListener('click', () => {
        state.activeType = b.dataset.typeId;
        saveState();
        renderLiveTab();
      });
    });

    const grid = document.getElementById('liveGoalGrid');
    grid.innerHTML = orderedZones().map(z => {
      const zst = calcStats(gkShots.filter(s => s.zoneId === z.id));
      const heat = zst.onTarget === 0 ? 'heat-none' : zst.pct >= 50 ? 'heat-high' : zst.pct >= 30 ? 'heat-mid' : 'heat-low';
      return `
        <button type="button" data-zone-id="${z.id}" class="zone-cell ${heat}">
          <span class="zone-label">${z.label}</span>
          ${zst.onTarget > 0 ? `
            <span class="zone-pct tabular-nums" dir="ltr">${zst.pct}%</span>
            <span class="zone-ratio tabular-nums" dir="ltr">${zst.saves}/${zst.onTarget}</span>
          ` : `
            <span class="muted" style="opacity:0.5;font-size:1.1rem;">+</span>
            <span class="zone-ratio tabular-nums">${zst.misses ? zst.misses + ' خارج' : ''}</span>
          `}
        </button>
      `;
    }).join('');
    grid.querySelectorAll('[data-zone-id]').forEach(btn => {
      btn.addEventListener('click', () => recordShot(Number(btn.dataset.zoneId), ''));
    });

    const recentWrap = document.getElementById('recentShotsList');
    document.getElementById('recentCountHint').textContent = state.shots.length;
    const recent = state.shots.slice(-5).reverse();
    if (!recent.length) {
      recentWrap.innerHTML = `<p class="text-xs muted text-center" style="margin:6px 0;">شغّل الساعة واضغط على المرمى لبدء التسجيل!</p>`;
    } else {
      recentWrap.innerHTML = recent.map(s => {
        const gk = getGkById(s.gkId);
        const z = s.zoneId ? getZoneById(s.zoneId) : null;
        const loc = z ? z.label : (s.missReason || 'خارج المرمى');
        const badge = s.outcome === 'save' ? 'badge-save' : s.outcome === 'goal' ? 'badge-goal' : 'badge-miss';
        return `
          <div class="recent-item">
            <div class="recent-left">
              <span class="time-pill tabular-nums" dir="ltr">${escapeHtml(getShotMatchLabel(s))}</span>
              <span class="badge ${badge}">${OUTCOME_LABELS[s.outcome]}</span>
              <span class="truncate">${escapeHtml(getTypeLabel(s.type))} • ${escapeHtml(loc)}</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;" class="muted">
              <span class="tabular-nums">#${escapeHtml(gk.number)}</span>
              <button type="button" data-del-shot="${s.id}" class="btn-danger-text del-shot-btn" style="font-size:1rem;">×</button>
            </div>
          </div>
        `;
      }).join('');
      recentWrap.querySelectorAll('.del-shot-btn').forEach(btn => {
        btn.addEventListener('click', () => deleteShotById(btn.dataset.delShot));
      });
    }

    document.getElementById('demoBanner').classList.toggle('hidden', state.shots.length > 0);
  }

  function populateSelectFilters() {
    const fillGk = (id) => {
      const el = document.getElementById(id);
      const prev = el.value;
      el.innerHTML = `<option value="all">جميع الحراس</option>` +
        state.goalkeepers.map(g => `<option value="${escapeHtml(g.id)}">#${escapeHtml(g.number)} ${escapeHtml(g.name)}</option>`).join('');
      el.value = state.goalkeepers.some(g => g.id === prev) ? prev : 'all';
    };
    fillGk('filterGk');
    fillGk('logFilterGk');

    const ft = document.getElementById('filterType');
    const prevT = ft.value;
    ft.innerHTML = `<option value="all">جميع الأنواع</option>` +
      SHOT_TYPES.map(t => `<option value="${t.id}">${t.label}</option>`).join('');
    ft.value = prevT || 'all';
  }

  function renderTimelineChart(filtered) {
    const wrap = document.getElementById('timelineChart');
    const halfMin = state.clock.halfMinutes || 30;
    const totalMin = halfMin * 2;
    const bucketSize = 5;
    const maxShotSec = filtered.reduce((mx, s) => Math.max(mx, typeof s.matchSec === 'number' ? s.matchSec : 0), 0);
    const chartEndMin = Math.max(totalMin, Math.ceil((maxShotSec + 1) / (bucketSize * 60)) * bucketSize);

    const buckets = [];
    for (let start = 0; start < chartEndMin; start += bucketSize) {
      buckets.push({ start, end: start + bucketSize, saves: 0, goals: 0 });
    }
    filtered.forEach(s => {
      if (s.outcome === 'miss') return;
      const idx = Math.min(buckets.length - 1, Math.floor((typeof s.matchSec === 'number' ? s.matchSec : 0) / (bucketSize * 60)));
      if (idx >= 0) {
        if (s.outcome === 'save') buckets[idx].saves++;
        else if (s.outcome === 'goal') buckets[idx].goals++;
      }
    });

    const maxVal = Math.max(1, ...buckets.map(b => Math.max(b.saves, b.goals)));
    wrap.innerHTML = `
      <div class="timeline-cols" dir="ltr">
        ${buckets.map(b => {
          const sH = Math.round((b.saves / maxVal) * 66);
          const gH = Math.round((b.goals / maxVal) * 66);
          return `
            <div class="timeline-col ${b.start === halfMin ? 'half-sep' : ''}" title="${b.start}-${b.end} د: ${b.saves} تصدي، ${b.goals} هدف">
              <div class="timeline-bars">
                <div class="t-bar-wrap">
                  ${b.saves > 0 ? `<span class="t-bar-num tabular-nums" style="color:var(--success)">${b.saves}</span>` : ''}
                  <div class="t-bar" style="height:${b.saves > 0 ? Math.max(8, sH) : 3}px;background:${b.saves > 0 ? 'var(--success)' : 'var(--surface)'};"></div>
                </div>
                <div class="t-bar-wrap">
                  ${b.goals > 0 ? `<span class="t-bar-num tabular-nums" style="color:var(--error)">${b.goals}</span>` : ''}
                  <div class="t-bar" style="height:${b.goals > 0 ? Math.max(8, gH) : 3}px;background:${b.goals > 0 ? 'var(--error)' : 'var(--surface)'};"></div>
                </div>
              </div>
              <span class="text-xs muted tabular-nums">${b.start}-${b.end}</span>
            </div>
          `;
        }).join('')}
      </div>
      <div style="display:flex;justify-content:space-between;margin-top:8px;font-size:0.74rem;" class="muted" dir="ltr">
        <span>الشوط 1 (0–${halfMin})</span>
        <span>الشوط 2 (${halfMin}–${totalMin})</span>
      </div>
    `;
  }

  function renderAnalyticsTab() {
    populateSelectFilters();
    const fGk = document.getElementById('filterGk').value;
    const fHalf = document.getElementById('filterHalf').value;
    const fType = document.getElementById('filterType').value;

    const filtered = state.shots.filter(s =>
      (fGk === 'all' || s.gkId === fGk) &&
      (fHalf === 'all' || String(s.half) === fHalf) &&
      (fType === 'all' || s.type === fType)
    );

    const st = calcStats(filtered);
    const h1 = calcStats(filtered.filter(s => s.half === 1));
    const h2 = calcStats(filtered.filter(s => s.half === 2));

    document.getElementById('kpiSavePct').textContent = st.pct + '%';
    document.getElementById('kpiSaveRatio').textContent = `${st.saves} تصدي من ${st.onTarget} على المرمى`;
    document.getElementById('kpiSaves').textContent = st.saves;
    document.getElementById('kpiHalfSaves').textContent = `ش1: ${h1.saves} • ش2: ${h2.saves}`;
    document.getElementById('kpiGoals').textContent = st.goals;
    document.getElementById('kpiHalfGoals').textContent = `ش1: ${h1.goals} • ش2: ${h2.goals}`;
    document.getElementById('kpiMisses').textContent = st.misses;

    const insightsBox = document.getElementById('insightsBox');
    const zStats = ZONES.map(z => ({ z, st: calcStats(filtered.filter(s => s.zoneId === z.id)) })).filter(x => x.st.onTarget > 0);
    const tStats = SHOT_TYPES.map(t => ({ t, st: calcStats(filtered.filter(s => s.type === t.id)) })).filter(x => x.st.onTarget > 0);

    if (st.onTarget === 0) {
      insightsBox.innerHTML = `<div class="card text-xs muted text-center" style="grid-column:1/-1;">سجّل تسديدات أو حمّل البيانات التجريبية لإظهار الملاحظات تلقائياً.</div>`;
    } else {
      const bestZ = [...zStats].sort((a, b) => b.st.pct - a.st.pct || b.st.saves - a.st.saves)[0];
      const worstZ = [...zStats].sort((a, b) => a.st.pct - b.st.pct || b.st.goals - a.st.goals)[0];
      const mostGZ = [...zStats].sort((a, b) => b.st.goals - a.st.goals)[0];
      const bestT = [...tStats].sort((a, b) => b.st.pct - a.st.pct || b.st.saves - a.st.saves)[0];

      insightsBox.innerHTML = [
        { title: 'أفضل منطقة تصدي', val: bestZ ? bestZ.z.label : '—', sub: bestZ ? `${bestZ.st.pct}% (${bestZ.st.saves}/${bestZ.st.onTarget})` : '', tone: 'var(--success)' },
        { title: 'منطقة تحتاج انتباه', val: worstZ ? worstZ.z.label : '—', sub: worstZ ? `${worstZ.st.pct}% (${worstZ.st.saves}/${worstZ.st.onTarget})` : '', tone: 'var(--error)' },
        { title: 'أكثر منطقة أهدافاً', val: mostGZ && mostGZ.st.goals > 0 ? mostGZ.z.label : 'لا يوجد', sub: mostGZ && mostGZ.st.goals > 0 ? `${mostGZ.st.goals} أهداف` : 'شباك نظيفة', tone: 'var(--warning)' },
        { title: 'أفضل نوع تسديدة', val: bestT ? bestT.t.label : '—', sub: bestT ? `${bestT.st.pct}% (${bestT.st.saves}/${bestT.st.onTarget})` : '', tone: 'var(--primary)' }
      ].map(c => `
        <div class="kpi-box">
          <span class="kpi-label">${c.title}</span>
          <span style="font-size:0.95rem;font-weight:800;color:${c.tone};">${escapeHtml(c.val)}</span>
          <span class="kpi-sub tabular-nums">${escapeHtml(c.sub)}</span>
        </div>
      `).join('');
    }

    renderTimelineChart(filtered);

    const isShooter = state.perspective === 'shooter';
    document.getElementById('heatSideRight').textContent = isShooter ? 'يمين المرمى' : 'يمين الحارس';
    document.getElementById('heatSideLeft').textContent = isShooter ? 'يسار المرمى' : 'يسار الحارس';
    document.getElementById('heatPerspectiveNote').textContent = isShooter ? 'منظور المسدّد' : 'منظور الحارس';

    const heatGrid = document.getElementById('heatmapGrid');
    heatGrid.innerHTML = orderedZones().map(z => {
      const zShots = filtered.filter(s => s.zoneId === z.id);
      const zst = calcStats(zShots);
      const heat = zst.onTarget === 0 ? 'heat-none' : zst.pct >= 50 ? 'heat-high' : zst.pct >= 30 ? 'heat-mid' : 'heat-low';
      const dots = zShots.filter(s => s.outcome !== 'miss').slice(0, 12).map(s =>
        `<span class="dot dot-sm ${s.outcome === 'save' ? 'dot-save' : 'dot-goal'}"></span>`
      ).join('');
      return `
        <button type="button" data-heat-zone="${z.id}" class="zone-cell ${heat} ${selectedHeatmapZoneId === z.id ? 'selected' : ''}">
          <span class="zone-label">${z.label}</span>
          ${zst.onTarget > 0 ? `
            <span class="zone-pct tabular-nums" dir="ltr">${zst.pct}%</span>
            <div style="display:flex;flex-direction:column;align-items:center;gap:3px;">
              <span class="zone-ratio tabular-nums" dir="ltr">${zst.saves}/${zst.onTarget}</span>
              <div style="display:flex;gap:2px;flex-wrap:wrap;justify-content:center;">${dots}</div>
            </div>
          ` : `<span class="muted" style="opacity:0.5;">—</span><span class="zone-ratio">0</span>`}
        </button>
      `;
    }).join('');
    heatGrid.querySelectorAll('[data-heat-zone]').forEach(btn => {
      btn.addEventListener('click', () => {
        const zid = Number(btn.dataset.heatZone);
        selectedHeatmapZoneId = selectedHeatmapZoneId === zid ? null : zid;
        renderAnalyticsTab();
      });
    });

    const detail = document.getElementById('zoneDetailPanel');
    if (selectedHeatmapZoneId) {
      const z = getZoneById(selectedHeatmapZoneId);
      const zShots = filtered.filter(s => s.zoneId === selectedHeatmapZoneId);
      const zst = calcStats(zShots);
      detail.classList.remove('hidden');
      detail.innerHTML = `
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">
          <strong>تفاصيل منطقة: ${z.label}</strong>
          <span class="muted tabular-nums">${zst.saves} تصدي • ${zst.goals} هدف • ${zst.misses} خارج</span>
        </div>
        ${zShots.length === 0 ? `<span class="muted">لا توجد تسديدات ضمن الفلتر الحالي.</span>` : `
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            ${zShots.map(s => `
              <span class="badge ${s.outcome === 'save' ? 'badge-save' : s.outcome === 'goal' ? 'badge-goal' : 'badge-miss'} tabular-nums">
                <span dir="ltr">${escapeHtml(getShotMatchLabel(s))}</span> • ${OUTCOME_LABELS[s.outcome]} • ${getTypeLabel(s.type)}
              </span>
            `).join('')}
          </div>
        `}
      `;
    } else {
      detail.classList.add('hidden');
    }

    document.getElementById('shotTypeBars').innerHTML = SHOT_TYPES.map(t => {
      const tst = calcStats(filtered.filter(s => s.type === t.id));
      const color = tst.onTarget === 0 ? 'var(--border)' : tst.pct >= 50 ? 'var(--success)' : tst.pct >= 30 ? 'var(--warning)' : 'var(--error)';
      return `
        <div class="bar-item">
          <div class="bar-head">
            <strong>${t.label}</strong>
            <span class="tabular-nums">
              <span class="muted">${tst.saves} تصدي / ${tst.goals} هدف${tst.misses ? ' / ' + tst.misses + ' خارج' : ''}</span>
              <strong dir="ltr" style="margin-right:8px;">${tst.onTarget ? tst.pct + '%' : '—'}</strong>
            </span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${tst.onTarget ? tst.pct : 0}%;background:${color};"></div></div>
        </div>
      `;
    }).join('');

    document.getElementById('halfComparison').innerHTML = [
      { title: 'الشوط الأول', st: h1 },
      { title: 'الشوط الثاني', st: h2 }
    ].map(item => `
      <div class="half-comp-card">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong class="text-sm">${item.title}</strong>
          <strong class="tabular-nums" dir="ltr" style="color:var(--primary);font-size:1.15rem;">${item.st.pct}%</strong>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${item.st.pct}%;background:var(--primary);"></div></div>
        <div style="display:flex;justify-content:space-between;" class="text-xs muted tabular-nums">
          <span>تصديات: ${item.st.saves}</span>
          <span>أهداف: ${item.st.goals}</span>
        </div>
      </div>
    `).join('');

    document.getElementById('gkCompareBody').innerHTML = state.goalkeepers.map(g => {
      const gShots = state.shots.filter(s => s.gkId === g.id && (fHalf === 'all' || String(s.half) === fHalf));
      const gst = calcStats(gShots);
      const p7 = calcStats(gShots.filter(s => s.type === '7m'));
      const fb = calcStats(gShots.filter(s => s.type === 'fb'));
      const badge = gst.onTarget === 0 ? '' : gst.pct >= 50 ? 'badge-save' : gst.pct >= 30 ? 'badge-miss' : 'badge-goal';
      return `
        <tr>
          <td><strong>#${escapeHtml(g.number)} ${escapeHtml(g.name)}</strong></td>
          <td class="text-center"><span class="badge ${badge} tabular-nums" dir="ltr">${gst.onTarget ? gst.pct + '%' : '—'}</span></td>
          <td class="text-center tabular-nums">${gst.saves}</td>
          <td class="text-center tabular-nums">${gst.goals}</td>
          <td class="text-center tabular-nums"><strong>${gst.onTarget}</strong></td>
          <td class="text-center tabular-nums muted">${gst.misses}</td>
          <td class="text-center tabular-nums" dir="ltr">${p7.onTarget ? `${p7.saves}/${p7.onTarget}` : '—'}</td>
          <td class="text-center tabular-nums" dir="ltr">${fb.onTarget ? `${fb.saves}/${fb.onTarget}` : '—'}</td>
        </tr>
      `;
    }).join('');
  }

  function renderManageTab() {
    populateSelectFilters();

    const roster = document.getElementById('gkRosterList');
    roster.innerHTML = state.goalkeepers.map(g => {
      const gst = calcStats(state.shots.filter(s => s.gkId === g.id));
      return `
        <div class="roster-row">
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="badge" style="background:var(--surface);">#${escapeHtml(g.number)}</span>
            <strong>${escapeHtml(g.name)}</strong>
            <span class="text-xs muted tabular-nums">(${gst.onTarget} على المرمى)</span>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            ${g.id === state.activeGkId ? `<span class="text-xs" style="color:var(--primary);font-weight:800;">نشط</span>` : `<button type="button" data-activate-gk="${escapeHtml(g.id)}" class="btn-link activate-gk-btn">تفعيل</button>`}
            ${state.goalkeepers.length > 1 ? `<button type="button" data-remove-gk="${escapeHtml(g.id)}" class="btn-danger-text remove-gk-btn">حذف</button>` : ''}
          </div>
        </div>
      `;
    }).join('');
    roster.querySelectorAll('.activate-gk-btn').forEach(btn => {
      btn.addEventListener('click', () => { state.activeGkId = btn.dataset.activateGk; saveState(); renderAll(); });
    });
    roster.querySelectorAll('.remove-gk-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.removeGk;
        if (state.shots.some(s => s.gkId === id) && !confirm('هذا الحارس لديه تسديدات مسجلة. متابعة الحذف؟')) return;
        state.goalkeepers = state.goalkeepers.filter(g => g.id !== id);
        if (state.activeGkId === id) state.activeGkId = state.goalkeepers[0].id;
        saveState();
        renderAll();
      });
    });

    const fOut = document.getElementById('logFilterOutcome').value;
    const fGk = document.getElementById('logFilterGk').value;
    const filtered = state.shots.map((s, i) => ({ s, num: i + 1 }))
      .filter(x => (fOut === 'all' || x.s.outcome === fOut) && (fGk === 'all' || x.s.gkId === fGk))
      .reverse();

    const logWrap = document.getElementById('shotLogContainer');
    if (!filtered.length) {
      logWrap.innerHTML = `<p class="text-xs muted text-center" style="margin:12px 0;">لا توجد تسديدات مطابقة للعرض حالياً.</p>`;
    } else {
      logWrap.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>الشوط</th>
              <th>دقيقة المباراة</th>
              <th>الحارس</th>
              <th>النوع</th>
              <th>المنطقة</th>
              <th>النتيجة</th>
              <th>المسدد / ملاحظة</th>
              <th class="text-center">حذف</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map(({ s, num }) => {
              const gk = getGkById(s.gkId);
              const z = s.zoneId ? getZoneById(s.zoneId) : null;
              const loc = z ? z.label : (s.missReason || 'خارج المرمى');
              const badge = s.outcome === 'save' ? 'badge-save' : s.outcome === 'goal' ? 'badge-goal' : 'badge-miss';
              return `
                <tr>
                  <td class="muted tabular-nums">${num}</td>
                  <td class="tabular-nums">ش${s.half}</td>
                  <td><button type="button" data-edit-time="${s.id}" class="btn-link edit-time-btn tabular-nums" dir="ltr" style="font-weight:800;color:var(--primary);">${escapeHtml(getShotMatchLabel(s))}</button></td>
                  <td>#${escapeHtml(gk.number)} ${escapeHtml(gk.name)}</td>
                  <td>${escapeHtml(getTypeLabel(s.type))}</td>
                  <td>${escapeHtml(loc)}</td>
                  <td><span class="badge ${badge}">${OUTCOME_LABELS[s.outcome]}</span></td>
                  <td class="muted">${s.shooter ? `<strong style="color:var(--fg)" class="tabular-nums">#${escapeHtml(s.shooter)}</strong> ` : ''}${escapeHtml(s.note || '')}</td>
                  <td class="text-center"><button type="button" data-log-del="${s.id}" class="btn-danger-text log-del-btn" style="font-size:1rem;">×</button></td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      `;
      logWrap.querySelectorAll('.edit-time-btn').forEach(btn => btn.addEventListener('click', () => editShotMatchTime(btn.dataset.editTime)));
      logWrap.querySelectorAll('.log-del-btn').forEach(btn => btn.addEventListener('click', () => deleteShotById(btn.dataset.logDel)));
    }

    document.getElementById('archiveCount').textContent = `${state.archive.length} مباراة`;
    const archWrap = document.getElementById('archiveList');
    if (!state.archive.length) {
      archWrap.innerHTML = `<p class="text-xs muted text-center" style="margin:6px 0;">لا توجد مباريات محفوظة في الأرشيف بعد.</p>`;
    } else {
      archWrap.innerHTML = state.archive.map(m => {
        const st = calcStats(m.shots);
        return `
          <div class="archive-item">
            <div>
              <strong>ضد: ${escapeHtml(m.opponent || 'مباراة بدون اسم')}</strong>
              <span class="muted tabular-nums"> (${escapeHtml(m.matchDate)})</span>
              <div class="text-xs muted tabular-nums">نسبة التصدي: <strong style="color:var(--fg)" dir="ltr">${st.pct}%</strong> • تصديات: ${st.saves} • أهداف: ${st.goals} • خارج: ${st.misses}</div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;">
              <button type="button" data-load-arch="${m.id}" class="btn btn-ghost load-arch-btn">فتح</button>
              <button type="button" data-del-arch="${m.id}" class="btn-danger-text del-arch-btn">حذف</button>
            </div>
          </div>
        `;
      }).join('');
      archWrap.querySelectorAll('.load-arch-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const m = state.archive.find(x => x.id === btn.dataset.loadArch);
          if (!m) return;
          if (state.shots.length > 0 && !confirm('سيتم استبدال المباراة الحالية. متابعة؟')) return;
          state.opponent = m.opponent;
          state.matchDate = m.matchDate;
          state.goalkeepers = JSON.parse(JSON.stringify(m.goalkeepers));
          state.activeGkId = state.goalkeepers[0].id;
          state.shots = JSON.parse(JSON.stringify(m.shots));
          state.currentTab = 'analytics';
          saveState();
          showToast('تم فتح المباراة من الأرشيف', 'info');
          renderAll();
        });
      });
      archWrap.querySelectorAll('.del-arch-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          if (!confirm('حذف المباراة من الأرشيف؟')) return;
          state.archive = state.archive.filter(x => x.id !== btn.dataset.delArch);
          saveState();
          renderManageTab();
        });
      });
    }
  }

  function renderAll() {
    renderHeader();
    renderLiveTab();
    if (state.currentTab === 'analytics') renderAnalyticsTab();
    if (state.currentTab === 'manage') renderManageTab();
  }

  function addGoalkeeper(number, name) {
    const cleanName = name.trim();
    if (!cleanName) return;
    const cleanNum = String(number || '').trim() || String(state.goalkeepers.length + 1);
    const gk = { id: uid(), number: cleanNum, name: cleanName };
    state.goalkeepers.push(gk);
    state.activeGkId = gk.id;
    saveState();
    showToast(`تمت إضافة الحارس #${gk.number} ${gk.name}`, 'save');
    renderAll();
  }

  // Event bindings
  initTheme();
  document.getElementById('btnThemeToggle').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try { window.localStorage.setItem(THEME_KEY, next); } catch (e) {}
  });

  document.getElementById('btnClockToggle').addEventListener('click', toggleClock);
  document.getElementById('btnClockMinus10').addEventListener('click', () => shiftClock(-10));
  document.getElementById('btnClockPlus10').addEventListener('click', () => shiftClock(10));
  document.getElementById('btnStartSecondHalf').addEventListener('click', startSecondHalf);

  const clockModal = document.getElementById('clockModal');
  function openClockModal() {
    const cur = getCurrentMatchSec();
    document.getElementById('manualMinInput').value = Math.floor(cur / 60);
    document.getElementById('manualSecInput').value = cur % 60;
    document.querySelectorAll('.half-min-btn').forEach(b => b.classList.toggle('active', Number(b.dataset.halfMin) === state.clock.halfMinutes));
    clockModal.classList.remove('hidden');
  }
  function closeClockModal() { clockModal.classList.add('hidden'); }
  document.getElementById('btnOpenClockModal').addEventListener('click', openClockModal);
  document.getElementById('btnClockSettings').addEventListener('click', openClockModal);
  document.getElementById('closeClockModal').addEventListener('click', closeClockModal);
  clockModal.addEventListener('click', e => { if (e.target === clockModal) closeClockModal(); });

  document.querySelectorAll('.half-min-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.clock.halfMinutes = Number(btn.dataset.halfMin);
      saveState();
      document.querySelectorAll('.half-min-btn').forEach(b => b.classList.toggle('active', Number(b.dataset.halfMin) === state.clock.halfMinutes));
      updateClockUI();
      if (state.currentTab === 'analytics') renderAnalyticsTab();
      showToast(`مدة الشوط: ${state.clock.halfMinutes} دقيقة`, 'info');
    });
  });

  document.getElementById('manualClockForm').addEventListener('submit', e => {
    e.preventDefault();
    const m = Math.max(0, Number(document.getElementById('manualMinInput').value) || 0);
    const s = Math.max(0, Math.min(59, Number(document.getElementById('manualSecInput').value) || 0));
    setClockTo(m * 60 + s);
    closeClockModal();
    showToast(`تم ضبط الساعة على ${formatClock(m * 60 + s)}`, 'save');
  });

  document.getElementById('btnResetClockZero').addEventListener('click', () => {
    state.clock.running = false;
    state.clock.startedAt = null;
    state.clock.baseSec = 0;
    state.activeHalf = 1;
    saveState();
    closeClockModal();
    renderAll();
    showToast('تم تصفير الساعة', 'info');
  });

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.currentTab = btn.dataset.tab;
      saveState();
      renderAll();
    });
  });

  document.getElementById('opponentInput').addEventListener('input', e => {
    state.opponent = e.target.value;
    saveState();
  });

  document.getElementById('btnUndo').addEventListener('click', undoLastShot);
  document.getElementById('btnExportCsvHeader').addEventListener('click', exportCSV);
  document.getElementById('btnExportCsv').addEventListener('click', exportCSV);
  document.getElementById('btnPrintReport').addEventListener('click', () => window.print());

  document.getElementById('btnTogglePerspective').addEventListener('click', () => {
    state.perspective = state.perspective === 'shooter' ? 'gk' : 'shooter';
    saveState();
    renderAll();
  });

  document.querySelectorAll('.half-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeHalf = Number(btn.dataset.half);
      saveState();
      renderAll();
    });
  });

  document.querySelectorAll('[data-outcome]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeOutcome = btn.dataset.outcome;
      saveState();
      renderLiveTab();
    });
  });

  document.querySelectorAll('.quick-miss-btn').forEach(btn => {
    btn.addEventListener('click', () => recordShot(null, btn.dataset.quickMiss));
  });

  ['filterGk', 'filterHalf', 'filterType'].forEach(id => document.getElementById(id).addEventListener('change', renderAnalyticsTab));
  document.getElementById('btnResetFilters').addEventListener('click', () => {
    document.getElementById('filterGk').value = 'all';
    document.getElementById('filterHalf').value = 'all';
    document.getElementById('filterType').value = 'all';
    selectedHeatmapZoneId = null;
    renderAnalyticsTab();
  });
  ['logFilterOutcome', 'logFilterGk'].forEach(id => document.getElementById(id).addEventListener('change', renderManageTab));

  document.getElementById('btnLoadDemoInline').addEventListener('click', loadDemoMatch);
  document.getElementById('btnLoadDemo').addEventListener('click', loadDemoMatch);

  document.getElementById('addGkForm').addEventListener('submit', e => {
    e.preventDefault();
    addGoalkeeper(document.getElementById('newGkNumber').value, document.getElementById('newGkName').value);
    document.getElementById('newGkNumber').value = '';
    document.getElementById('newGkName').value = '';
  });

  const gkModal = document.getElementById('quickGkModal');
  document.getElementById('btnQuickAddGk').addEventListener('click', () => {
    gkModal.classList.remove('hidden');
    document.getElementById('modalGkName').focus();
  });
  document.getElementById('closeQuickGkModal').addEventListener('click', () => gkModal.classList.add('hidden'));
  gkModal.addEventListener('click', e => { if (e.target === gkModal) gkModal.classList.add('hidden'); });
  document.getElementById('quickAddGkForm').addEventListener('submit', e => {
    e.preventDefault();
    addGoalkeeper(document.getElementById('modalGkNumber').value, document.getElementById('modalGkName').value);
    document.getElementById('modalGkNumber').value = '';
    document.getElementById('modalGkName').value = '';
    gkModal.classList.add('hidden');
  });

  document.getElementById('btnSaveMatch').addEventListener('click', () => {
    if (!state.shots.length) {
      showToast('لا توجد تسديدات لحفظها', 'miss');
      return;
    }
    state.archive.unshift({
      id: uid(),
      opponent: state.opponent || 'مباراة بدون اسم',
      matchDate: state.matchDate,
      goalkeepers: JSON.parse(JSON.stringify(state.goalkeepers)),
      shots: JSON.parse(JSON.stringify(state.shots))
    });
    saveState();
    showToast('تم حفظ المباراة في الأرشيف', 'save');
    renderManageTab();
  });

  document.getElementById('btnNewMatch').addEventListener('click', () => {
    if (state.shots.length > 0 && !confirm('بدء مباراة جديدة وتصفير الساعة والتسديدات الحالية؟')) return;
    state.opponent = '';
    state.matchDate = todayISO();
    state.activeHalf = 1;
    state.clock.running = false;
    state.clock.startedAt = null;
    state.clock.baseSec = 0;
    state.shots = [];
    selectedHeatmapZoneId = null;
    saveState();
    showToast('تم بدء مباراة جديدة', 'info');
    renderAll();
  });

  document.getElementById('btnClearCurrent').addEventListener('click', () => {
    if (!state.shots.length || !confirm('مسح جميع تسديدات المباراة الحالية؟')) return;
    state.shots = [];
    selectedHeatmapZoneId = null;
    saveState();
    showToast('تم مسح تسديدات المباراة', 'info');
    renderAll();
  });

  document.addEventListener('keydown', e => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undoLastShot();
    } else if (e.code === 'Space') {
      e.preventDefault();
      toggleClock();
    }
  });

  // PWA install prompt & smart device guide
  const installBtn = document.getElementById('btnInstallApp');
  const installModal = document.getElementById('installModal');
  const installSteps = document.getElementById('installGuideSteps');
  const isStandalone = () =>
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true;

  function renderInstallGuide() {
    const ua = navigator.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isInApp = /WhatsApp|Telegram|FBAN|FBAV|Instagram|Line|WebView|wv\)/i.test(ua);

    let html = '';
    if (isInApp) {
      html += `<div class="badge badge-miss" style="white-space:normal;line-height:1.5;">أنت فاتح الرابط داخل متصفح تطبيق آخر! اضغط <strong>«نسخ الرابط»</strong> بالأسفل وافتحه مباشرة في <strong>${isIOS ? 'Safari' : 'Chrome'}</strong>.</div>`;
    }
    if (isIOS) {
      html += `
        <ol style="margin:0;padding-right:20px;display:flex;flex-direction:column;gap:8px;font-size:0.84rem;">
          <li>تأكد إنك فاتح الرابط في متصفح <strong>Safari</strong> (مو داخل الواتساب أو المحادثة).</li>
          <li>اضغط أيقونة <strong>المشاركة</strong> (مربع طالع منه سهم للأعلى أسفل الشاشة).</li>
          <li>انزل بالقائمة واضغط <strong>«إضافة إلى الشاشة الرئيسية»</strong> (Add to Home Screen).</li>
          <li>اضغط <strong>«إضافة»</strong> أعلى الشاشة — ويصير التطبيق موجود كأيقونة ويشتغل <strong>بدون إنترنت</strong>.</li>
        </ol>
      `;
    } else if (isAndroid) {
      html += `
        <ol style="margin:0;padding-right:20px;display:flex;flex-direction:column;gap:8px;font-size:0.84rem;">
          <li>افتح الرابط في متصفح <strong>Chrome</strong>.</li>
          <li>اضغط على الثلاث نقاط <strong>⋮</strong> أعلى الزاوية.</li>
          <li>اختر <strong>«تثبيت التطبيق»</strong> أو <strong>«الإضافة إلى الشاشة الرئيسية»</strong>.</li>
          <li>أكّد التثبيت — وراح تنزل أيقونة التطبيق مباشرة على جهازك وتشتغل <strong>بدون إنترنت</strong>.</li>
        </ol>
      `;
    } else {
      html += `
        <ol style="margin:0;padding-right:20px;display:flex;flex-direction:column;gap:8px;font-size:0.84rem;">
          <li><strong>آيفون / آيباد (Safari):</strong> زر المشاركة ← <strong>إضافة إلى الشاشة الرئيسية</strong>.</li>
          <li><strong>أندرويد (Chrome):</strong> القائمة ⋮ ← <strong>تثبيت التطبيق</strong>.</li>
          <li><strong>كمبيوتر (Chrome / Edge):</strong> اضغط أيقونة التثبيت داخل شريط العنوان.</li>
        </ol>
      `;
    }
    installSteps.innerHTML = html;
  }

  if (isStandalone()) {
    installBtn.classList.add('hidden');
  }

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstallPrompt = e;
    installBtn.classList.remove('hidden');
  });

  installBtn.addEventListener('click', async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      return;
    }
    renderInstallGuide();
    installModal.classList.remove('hidden');
  });

  document.getElementById('closeInstallModal').addEventListener('click', () => installModal.classList.add('hidden'));
  installModal.addEventListener('click', e => { if (e.target === installModal) installModal.classList.add('hidden'); });
  document.getElementById('btnCopyAppUrl').addEventListener('click', async () => {
    const url = window.location.href.split('#')[0];
    try {
      await navigator.clipboard.writeText(url);
      showToast('تم نسخ الرابط — الصقه في Safari أو Chrome', 'save');
    } catch (e) {
      prompt('انسخ الرابط وافتحه في Safari أو Chrome:', url);
    }
  });

  window.addEventListener('appinstalled', () => {
    installBtn.classList.add('hidden');
    installModal.classList.add('hidden');
    showToast('تم تثبيت التطبيق على جهازك!', 'save');
  });

  // Register Service Worker for offline hall use
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  renderAll();
})();
