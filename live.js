/* =====================================================================
   MOKAMO PREMIER LEAGUE - SEASON 2 / 2027
   CRICBUZZ-STYLE LIVE MATCH CENTER, PLAYING XI, SCHEDULE & ARCHIVE
===================================================================== */

const API_URL =
  'https://script.google.com/macros/s/AKfycbxhXLRdU-0Ft9-KJBUkxBREQxNLPHxK8tKj6Y-wmL6mdMFRDkaGrGTmn-GzY2PeH003/exec';

let liveMatch = null;
let viewingArchiveMatch = null;
let scheduleList = [];
let matchHistory = [];
let teamsList = [];
let auctionResults = {};
let scorerPin = '';
let currentMainTab = 'match';
let currentSubTab = 'live';
let lastLiveSignature = '';
let undoStack = [];

/* =====================================================================
   HELPERS
===================================================================== */
async function apiRequest(payload) {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'Server error');
  return data;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}

function driveImgUrl(url) {
  if (!url) return '';
  const m = String(url).match(/\/d\/([a-zA-Z0-9_-]+)/) || String(url).match(/[?&]id=([a-zA-Z0-9_-]+)/);
  return m && m[1] ? `https://drive.google.com/thumbnail?id=${m[1]}&sz=w200` : url;
}

function teamLogoHtml(teamId) {
  const t = teamsList.find(tm => tm.id === teamId);
  if (t && t.logoUrl) {
    return `<img class="team-logo-sm" src="${escapeHtml(driveImgUrl(t.logoUrl))}" alt="" onerror="this.style.display='none'">`;
  }
  return `<span class="team-dot" style="background:${escapeHtml((t && t.color) || '#E8B83A')}"></span>`;
}

function formatOvers(balls) {
  const b = Number(balls) || 0;
  return `${Math.floor(b / 6)}.${b % 6}`;
}

function calcSR(runs, balls) {
  if (!balls) return '0.00';
  return ((runs / balls) * 100).toFixed(2);
}

function calcEco(runs, balls) {
  if (!balls) return '0.00';
  return (runs / (balls / 6)).toFixed(2);
}

/* =====================================================================
   TABS
===================================================================== */
function showLiveMainTab(tab) {
  currentMainTab = tab;
  ['match', 'schedule', 'points', 'leaders', 'history', 'scorer'].forEach(t => {
    document.getElementById(t + 'View')?.classList.toggle('hidden', t !== tab);
    const btnId = 'tab' + t.charAt(0).toUpperCase() + t.slice(1);
    document.getElementById(btnId)?.classList.toggle('active', t === tab);
  });

  if (tab === 'match') renderActiveMatch();
  if (tab === 'schedule') renderScheduleView();
  if (tab === 'points') renderPointsTable();
  if (tab === 'leaders') renderLeaderboard();
  if (tab === 'history') renderHistoryView();
}

function showMatchSubTab(sub) {
  currentSubTab = sub;
  const map = { live: 'Live', scorecard: 'Scorecard', lineup: 'Lineup', comm: 'Comm' };
  Object.keys(map).forEach(k => {
    document.getElementById('subView' + map[k])?.classList.toggle('hidden', k !== sub);
    document.getElementById('sub' + map[k])?.classList.toggle('active', k === sub);
  });
}

/* =====================================================================
   RENDER MATCH VIEW (LIVE OR ARCHIVED)
===================================================================== */
function getDisplayedMatch() {
  return viewingArchiveMatch || liveMatch;
}

function renderActiveMatch() {
  const m = getDisplayedMatch();
  const empty = document.getElementById('noLiveMatch');
  const content = document.getElementById('liveMatchContent');

  if (!m) {
    empty?.classList.remove('hidden');
    content?.classList.add('hidden');
    return;
  }

  empty?.classList.add('hidden');
  content?.classList.remove('hidden');

  document.getElementById('cbMatchTitle').textContent =
    `${m.title || 'Match'} · ${m.venue || 'Mokamo Ground'} (${m.overs || 10} Ov)`;

  const badge = document.getElementById('cbMatchBadge');
  if (badge) {
    badge.textContent = m.status || 'LIVE';
    badge.className = 'badge ' + (m.status === 'LIVE' ? 'paid' : 'pending');
  }

  document.getElementById('cbTossBar').innerHTML = m.tossWinnerName
    ? `🪙 <strong>${escapeHtml(m.tossWinnerName)}</strong> won the toss and elected to <strong>${escapeHtml(m.tossDecision || 'Bat')}</strong> first.`
    : 'Toss details pending.';

  const inn1 = m.innings1;
  const inn2 = m.innings2;
  const curInn = m.currentInnings === 2 && inn2 ? inn2 : inn1;

  // Teams Score Boxes
  const scoreForTeam = (teamId) => {
    if (inn1 && inn1.battingTeamId === teamId) return inn1;
    if (inn2 && inn2.battingTeamId === teamId) return inn2;
    return null;
  };

  const renderTeamBox = (teamId, teamName) => {
    const inn = scoreForTeam(teamId);
    const isBat = curInn && curInn.battingTeamId === teamId && m.status === 'LIVE';
    const scoreTxt = inn ? `${inn.runs}/${inn.wickets}` : 'Yet to bat';
    const ovTxt = inn ? `${formatOvers(inn.balls)} Ov` : '';
    return `
      <div class="cb-team-box ${isBat ? 'is-batting' : ''}">
        <div class="cb-team-name">${teamLogoHtml(teamId)} ${escapeHtml(teamName)}</div>
        <div>
          <div class="cb-score-num">${escapeHtml(scoreTxt)}</div>
          <div class="cb-score-ov">${escapeHtml(ovTxt)}</div>
        </div>
      </div>
    `;
  };

  document.getElementById('cbTeamsScore').innerHTML =
    renderTeamBox(m.teamAId, m.teamAName) + renderTeamBox(m.teamBId, m.teamBName);

  // Status line (CRR / Target / Result)
  let statusLine = '';
  if (m.status === 'COMPLETED' && m.resultText) {
    statusLine = `🏆 ${m.resultText}` + (m.manOfTheMatch ? ` · Man of the Match: ${m.manOfTheMatch}` : '');
  } else if (curInn) {
    const crr = calcEco(curInn.runs, curInn.balls);
    if (m.currentInnings === 2 && inn1) {
      const target = (inn1.runs || 0) + 1;
      const need = Math.max(0, target - (curInn.runs || 0));
      const remBalls = Math.max(0, (Number(m.overs) || 10) * 6 - (curInn.balls || 0));
      const rrr = remBalls > 0 ? (need / (remBalls / 6)).toFixed(2) : '0.00';
      statusLine = `${curInn.battingTeamName} need ${need} runs in ${remBalls} balls (Target: ${target} · CRR: ${crr} · RRR: ${rrr})`;
    } else {
      statusLine = `${curInn.battingTeamName} batting · CRR: ${crr}`;
    }
  }
  document.getElementById('cbStatusLine').textContent = statusLine;

  // This Over
  const thisOverBox = document.getElementById('cbThisOver');
  if (thisOverBox && curInn) {
    const balls = curInn.thisOver || [];
    const pills = balls.map(b => {
      let cls = 'ball-pill';
      if (b === '4') cls += ' four';
      else if (b === '6') cls += ' six';
      else if (b === 'W') cls += ' wicket';
      else if (String(b).includes('WD') || String(b).includes('NB') || String(b).includes('LB')) cls += ' extra';
      return `<span class="${cls}">${escapeHtml(b)}</span>`;
    }).join('');
    thisOverBox.innerHTML = `<strong style="font-size:12px;color:var(--muted);margin-right:4px;">THIS OVER:</strong>` +
      (pills || '<span style="font-size:12px;color:var(--muted);">New over starting...</span>');
  }

  // Live Batters
  const batBody = document.getElementById('cbLiveBatters');
  if (batBody && curInn) {
    const activeNames = [curInn.striker, curInn.nonStriker].filter(Boolean);
    batBody.innerHTML = activeNames.length === 0
      ? '<tr><td colspan="6" style="color:var(--muted);text-align:center;">No active batters selected.</td></tr>'
      : activeNames.map((name, idx) => {
          const st = (curInn.batters && curInn.batters[name]) || { runs: 0, balls: 0, fours: 0, sixes: 0 };
          return `
            <tr>
              <td><strong>${escapeHtml(name)}${idx === 0 ? ' *' : ''}</strong></td>
              <td><strong>${st.runs}</strong></td>
              <td>${st.balls}</td>
              <td>${st.fours}</td>
              <td>${st.sixes}</td>
              <td>${calcSR(st.runs, st.balls)}</td>
            </tr>
          `;
        }).join('');
  }

  // Live Bowler
  const bowlBody = document.getElementById('cbLiveBowler');
  if (bowlBody && curInn) {
    const bName = curInn.currentBowler;
    if (!bName) {
      bowlBody.innerHTML = '<tr><td colspan="6" style="color:var(--muted);text-align:center;">No active bowler selected.</td></tr>';
    } else {
      const bw = (curInn.bowlers && curInn.bowlers[bName]) || { balls: 0, maidens: 0, runs: 0, wickets: 0 };
      bowlBody.innerHTML = `
        <tr>
          <td><strong>${escapeHtml(bName)} *</strong></td>
          <td>${formatOvers(bw.balls)}</td>
          <td>${bw.maidens || 0}</td>
          <td>${bw.runs}</td>
          <td><strong>${bw.wickets}</strong></td>
          <td>${calcEco(bw.runs, bw.balls)}</td>
        </tr>
      `;
    }
  }

  // Recent & Full Commentary
  const commList = (curInn && curInn.commentary) || [];
  const renderComm = (items) => items.length === 0
    ? '<div style="color:var(--muted);font-size:13px;padding:10px 0;">No commentary yet.</div>'
    : items.slice().reverse().map(c => `
        <div class="comm-item">
          <span class="comm-over">${escapeHtml(c.over)}</span>
          <span>${escapeHtml(c.text)}</span>
        </div>
      `).join('');

  document.getElementById('cbRecentComm').innerHTML = renderComm(commList.slice(-8));
  document.getElementById('cbFullComm').innerHTML = renderComm(commList);

  // Full Scorecard Tab
  renderFullScorecard(m);

  // Playing XI Tab
  renderPlayingXI(m);
}

function renderFullScorecard(m) {
  const box = document.getElementById('subViewScorecard');
  if (!box) return;

  const renderInnings = (inn, label) => {
    if (!inn) return '';
    const batRows = Object.keys(inn.batters || {}).map(name => {
      const b = inn.batters[name];
      return `
        <tr>
          <td><strong>${escapeHtml(name)}</strong><div style="font-size:11px;color:var(--muted);">${escapeHtml(b.outText || 'not out')}</div></td>
          <td><strong>${b.runs}</strong></td>
          <td>${b.balls}</td>
          <td>${b.fours}</td>
          <td>${b.sixes}</td>
          <td>${calcSR(b.runs, b.balls)}</td>
        </tr>
      `;
    }).join('');

    const xi = inn.battingXI || [];
    const batted = Object.keys(inn.batters || {});
    const yetToBat = xi.filter(n => !batted.includes(n));

    const bowlRows = Object.keys(inn.bowlers || {}).map(name => {
      const bw = inn.bowlers[name];
      return `
        <tr>
          <td><strong>${escapeHtml(name)}</strong></td>
          <td>${formatOvers(bw.balls)}</td>
          <td>${bw.maidens || 0}</td>
          <td>${bw.runs}</td>
          <td><strong>${bw.wickets}</strong></td>
          <td>${calcEco(bw.runs, bw.balls)}</td>
        </tr>
      `;
    }).join('');

    const fow = (inn.fow || []).map(f => `${f.score}-${f.wicket} (${f.batter}, ${f.over})`).join(' · ');

    return `
      <div class="panel" style="margin-bottom:16px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <h3 class="section-head" style="margin:0;border:none;padding:0;">${escapeHtml(inn.battingTeamName)} (${escapeHtml(label)})</h3>
          <strong style="font-family:'Oswald',sans-serif;font-size:20px;color:var(--gold);">${inn.runs}/${inn.wickets} (${formatOvers(inn.balls)} Ov)</strong>
        </div>

        <div class="table-wrap" style="margin-bottom:10px;">
          <table>
            <thead><tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr></thead>
            <tbody>${batRows || '<tr><td colspan="6" style="color:var(--muted);">No batting data</td></tr>'}</tbody>
          </table>
        </div>

        <div style="font-size:12px;color:var(--muted);margin-bottom:12px;">
          <strong>Extras:</strong> ${inn.extras || 0} (WD ${inn.wides || 0}, NB ${inn.noBalls || 0}, LB ${inn.legByes || 0})
          ${yetToBat.length ? `<br><strong>Yet to Bat:</strong> ${escapeHtml(yetToBat.join(', '))}` : ''}
          ${fow ? `<br><strong>Fall of Wickets:</strong> ${escapeHtml(fow)}` : ''}
        </div>

        <div class="table-wrap">
          <table>
            <thead><tr><th>Bowler</th><th>O</th><th>M</th><th>R</th><th>W</th><th>ECO</th></tr></thead>
            <tbody>${bowlRows || '<tr><td colspan="6" style="color:var(--muted);">No bowling data</td></tr>'}</tbody>
          </table>
        </div>
      </div>
    `;
  };

  box.innerHTML = renderInnings(m.innings1, '1st Innings') + renderInnings(m.innings2, '2nd Innings');
}

function renderPlayingXI(m) {
  const box = document.getElementById('subViewLineup');
  if (!box) return;

  const renderXI = (teamId, teamName, list) => `
    <div class="xi-card">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:12px;border-bottom:1px solid var(--border);padding-bottom:8px;">
        ${teamLogoHtml(teamId)}
        <h3 style="font-family:'Oswald',sans-serif;margin:0;color:var(--gold);">${escapeHtml(teamName)} — Playing XI</h3>
      </div>
      ${(list || []).length === 0
        ? '<div style="color:var(--muted);font-size:13px;">Lineup not announced yet.</div>'
        : list.map((p, i) => `<div class="xi-row"><span><strong>${i + 1}.</strong> ${escapeHtml(p)}</span></div>`).join('')}
    </div>
  `;

  box.innerHTML = `<div class="xi-grid">${renderXI(m.teamAId, m.teamAName, m.xiA)}${renderXI(m.teamBId, m.teamBName, m.xiB)}</div>`;
}

/* =====================================================================
   SCHEDULE, POINTS TABLE & ARCHIVE
===================================================================== */
function renderScheduleView() {
  const grid = document.getElementById('scheduleGrid');
  if (!grid) return;
  if (scheduleList.length === 0) {
    grid.innerHTML = '<div style="color:var(--muted);font-size:13px;">No matches scheduled yet.</div>';
    return;
  }

  grid.innerHTML = scheduleList.map(s => `
    <div class="fixture-card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <strong style="color:var(--gold-light);font-size:13px;">${escapeHtml(s.title)} · ${escapeHtml(s.overs)} Ov</strong>
        <span class="badge ${s.status === 'LIVE' || s.status === 'COMPLETED' ? 'paid' : 'pending'}">${escapeHtml(s.status || 'UPCOMING')}</span>
      </div>
      <div style="display:flex;align-items:center;gap:8px;font-family:'Oswald',sans-serif;font-size:18px;margin-bottom:6px;">
        ${teamLogoHtml(s.teamAId)} <span>${escapeHtml(s.teamAName)}</span>
        <span style="color:var(--muted);font-size:13px;">vs</span>
        ${teamLogoHtml(s.teamBId)} <span>${escapeHtml(s.teamBName)}</span>
      </div>
      <div style="font-size:12px;color:var(--muted);">📅 ${escapeHtml(s.date || 'TBA')} · 📍 ${escapeHtml(s.venue || 'Mokamo Ground')}</div>
      ${s.resultText ? `<div style="font-size:12.5px;color:var(--emerald);margin-top:6px;font-weight:600;">${escapeHtml(s.resultText)}</div>` : ''}
    </div>
  `).join('');
}

function renderPointsTable() {
  const body = document.getElementById('pointsTableBody');
  if (!body) return;

  const stats = {};
  teamsList.forEach(t => {
    stats[t.id] = { id: t.id, name: t.name, m: 0, w: 0, l: 0, t: 0, pts: 0, rf: 0, bf: 0, ra: 0, ba: 0 };
  });

  matchHistory.forEach(h => {
    const fm = h.fullMatch;
    if (!fm) return;
    [fm.teamAId, fm.teamBId].forEach(tid => {
      if (!stats[tid]) stats[tid] = { id: tid, name: tid === fm.teamAId ? fm.teamAName : fm.teamBName, m: 0, w: 0, l: 0, t: 0, pts: 0, rf: 0, bf: 0, ra: 0, ba: 0 };
      stats[tid].m += 1;
    });

    if (fm.winnerId && stats[fm.winnerId]) {
      stats[fm.winnerId].w += 1;
      stats[fm.winnerId].pts += 2;
      const loserId = fm.winnerId === fm.teamAId ? fm.teamBId : fm.teamAId;
      if (stats[loserId]) stats[loserId].l += 1;
    } else {
      if (stats[fm.teamAId]) { stats[fm.teamAId].t += 1; stats[fm.teamAId].pts += 1; }
      if (stats[fm.teamBId]) { stats[fm.teamBId].t += 1; stats[fm.teamBId].pts += 1; }
    }

    const i1 = fm.innings1;
    const i2 = fm.innings2;
    if (i1 && stats[i1.battingTeamId] && stats[i1.bowlingTeamId]) {
      stats[i1.battingTeamId].rf += i1.runs || 0;
      stats[i1.battingTeamId].bf += i1.balls || 0;
      stats[i1.bowlingTeamId].ra += i1.runs || 0;
      stats[i1.bowlingTeamId].ba += i1.balls || 0;
    }
    if (i2 && stats[i2.battingTeamId] && stats[i2.bowlingTeamId]) {
      stats[i2.battingTeamId].rf += i2.runs || 0;
      stats[i2.battingTeamId].bf += i2.balls || 0;
      stats[i2.bowlingTeamId].ra += i2.runs || 0;
      stats[i2.bowlingTeamId].ba += i2.balls || 0;
    }
  });

  const rows = Object.values(stats).map(s => {
    const rpoFor = s.bf > 0 ? s.rf / (s.bf / 6) : 0;
    const rpoAg = s.ba > 0 ? s.ra / (s.ba / 6) : 0;
    s.nrr = s.bf > 0 && s.ba > 0 ? (rpoFor - rpoAg) : 0;
    return s;
  }).sort((a, b) => b.pts - a.pts || b.nrr - a.nrr);

  if (rows.length === 0) {
    body.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--muted);">No teams found.</td></tr>';
    return;
  }

  body.innerHTML = rows.map((s, idx) => `
    <tr>
      <td>${idx + 1}</td>
      <td><div style="display:flex;align-items:center;gap:8px;">${teamLogoHtml(s.id)} <strong>${escapeHtml(s.name)}</strong></div></td>
      <td>${s.m}</td>
      <td>${s.w}</td>
      <td>${s.l}</td>
      <td>${s.t}</td>
      <td><strong style="color:var(--gold-light);">${s.pts}</strong></td>
      <td>${s.nrr >= 0 ? '+' : ''}${s.nrr.toFixed(3)}</td>
    </tr>
  `).join('');
}

function renderLeaderboard() {
  const orangeBody = document.getElementById('orangeCapBody');
  const purpleBody = document.getElementById('purpleCapBody');
  if (!orangeBody || !purpleBody) return;

  const batters = {};
  const bowlers = {};

  matchHistory.forEach(h => {
    const fm = h.fullMatch;
    if (!fm) return;
    [fm.innings1, fm.innings2].forEach(inn => {
      if (!inn) return;
      Object.keys(inn.batters || {}).forEach(name => {
        const b = inn.batters[name];
        if (!batters[name]) batters[name] = { name, m: 0, runs: 0, balls: 0, fours: 0, sixes: 0 };
        batters[name].m += 1;
        batters[name].runs += Number(b.runs) || 0;
        batters[name].balls += Number(b.balls) || 0;
        batters[name].fours += Number(b.fours) || 0;
        batters[name].sixes += Number(b.sixes) || 0;
      });
      Object.keys(inn.bowlers || {}).forEach(name => {
        const bw = inn.bowlers[name];
        if (!bowlers[name]) bowlers[name] = { name, m: 0, balls: 0, runs: 0, wickets: 0 };
        bowlers[name].m += 1;
        bowlers[name].balls += Number(bw.balls) || 0;
        bowlers[name].runs += Number(bw.runs) || 0;
        bowlers[name].wickets += Number(bw.wickets) || 0;
      });
    });
  });

  const topBat = Object.values(batters).sort((a, b) => b.runs - a.runs || b.sixes - a.sixes).slice(0, 15);
  const topBowl = Object.values(bowlers).sort((a, b) => b.wickets - a.wickets || a.runs - b.runs).slice(0, 15);

  orangeBody.innerHTML = topBat.length === 0
    ? '<tr><td colspan="8" style="text-align:center;color:var(--muted);">No batting stats yet.</td></tr>'
    : topBat.map((b, i) => `
        <tr>
          <td>${i + 1}</td>
          <td><strong>${escapeHtml(b.name)}</strong></td>
          <td>${b.m}</td>
          <td><strong style="color:var(--gold-light);">${b.runs}</strong></td>
          <td>${b.balls}</td>
          <td>${b.fours}</td>
          <td>${b.sixes}</td>
          <td>${calcSR(b.runs, b.balls)}</td>
        </tr>
      `).join('');

  purpleBody.innerHTML = topBowl.length === 0
    ? '<tr><td colspan="7" style="text-align:center;color:var(--muted);">No bowling stats yet.</td></tr>'
    : topBowl.map((bw, i) => `
        <tr>
          <td>${i + 1}</td>
          <td><strong>${escapeHtml(bw.name)}</strong></td>
          <td>${bw.m}</td>
          <td>${formatOvers(bw.balls)}</td>
          <td>${bw.runs}</td>
          <td><strong style="color:#d8b4fe;">${bw.wickets}</strong></td>
          <td>${calcEco(bw.runs, bw.balls)}</td>
        </tr>
      `).join('');
}

function renderHistoryView() {
  const grid = document.getElementById('historyGrid');
  if (!grid) return;
  if (matchHistory.length === 0) {
    grid.innerHTML = '<div style="color:var(--muted);font-size:13px;">No completed matches saved yet.</div>';
    return;
  }

  grid.innerHTML = matchHistory.slice().reverse().map((h, idx) => `
    <div class="fixture-card">
      <div style="font-size:12px;color:var(--gold-light);font-weight:700;margin-bottom:6px;">${escapeHtml(h.title)} · ${escapeHtml(h.date || '')}</div>
      <div style="font-size:15px;font-weight:700;margin-bottom:4px;">${escapeHtml(h.teamAName)}: <span style="color:var(--gold);">${escapeHtml(h.teamAScore)}</span> (${escapeHtml(h.teamAOvers)})</div>
      <div style="font-size:15px;font-weight:700;margin-bottom:8px;">${escapeHtml(h.teamBName)}: <span style="color:var(--gold);">${escapeHtml(h.teamBScore)}</span> (${escapeHtml(h.teamBOvers)})</div>
      <div style="font-size:12.5px;color:var(--emerald);font-weight:600;margin-bottom:10px;">${escapeHtml(h.resultText || '')}</div>
      <button type="button" class="mini-btn" onclick="openArchivedMatch('${escapeHtml(h.matchId)}')">View Full Scorecard</button>
    </div>
  `).join('');
}

function openArchivedMatch(matchId) {
  const found = matchHistory.find(h => String(h.matchId) === String(matchId));
  if (!found || !found.fullMatch) {
    alert('Full scorecard data not available for this match.');
    return;
  }
  viewingArchiveMatch = found.fullMatch;
  showLiveMainTab('match');
  showMatchSubTab('scorecard');
}

/* =====================================================================
   SCORER PANEL (ADMIN PIN)
===================================================================== */
async function unlockScorer() {
  const pin = document.getElementById('scorerPin')?.value.trim();
  const btn = document.getElementById('scorerLoginBtn');
  if (!pin) return;

  if (btn) { btn.disabled = true; btn.textContent = 'Checking...'; }
  try {
    await apiRequest({ action: 'list', pin: pin });
    scorerPin = pin;
    document.getElementById('scorerLoginCard')?.classList.add('hidden');
    document.getElementById('scorerPanel')?.classList.remove('hidden');
    populateScorerSetupDropdowns();
    syncScorerActiveBox();
  } catch (e) {
    alert(e.message || 'Wrong PIN.');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Unlock Scorer'; }
  }
}

function populateScorerSetupDropdowns() {
  const opts = teamsList.map(t => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}</option>`).join('');
  ['schedTeamA', 'schedTeamB'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = opts || '<option value="">Add teams in Auction first</option>';
  });
  const schedSel = document.getElementById('startMatchSelect');
  if (schedSel) {
    schedSel.innerHTML = scheduleList.length === 0
      ? '<option value="">No scheduled matches</option>'
      : scheduleList.map(s => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.title)}: ${escapeHtml(s.teamAName)} vs ${escapeHtml(s.teamBName)}</option>`).join('');
  }
  populateLineupPickers();
}

function getSquadNamesForTeam(teamId) {
  return Object.values(auctionResults || {})
    .filter(r => r.status === 'SOLD' && r.teamId === teamId)
    .map(r => r.playerName);
}

function populateLineupPickers() {
  const matchId = document.getElementById('startMatchSelect')?.value;
  const s = scheduleList.find(x => x.id === matchId);
  const tossSel = document.getElementById('tossWinnerSelect');
  if (!s || !tossSel) return;

  tossSel.innerHTML = `
    <option value="${escapeHtml(s.teamAId)}">${escapeHtml(s.teamAName)}</option>
    <option value="${escapeHtml(s.teamBId)}">${escapeHtml(s.teamBName)}</option>
  `;

  const squadA = getSquadNamesForTeam(s.teamAId);
  const squadB = getSquadNamesForTeam(s.teamBId);
  document.getElementById('xiTeamAText').value = squadA.join(', ');
  document.getElementById('xiTeamBText').value = squadB.join(', ');
}

async function addScheduledMatch() {
  const teamAId = document.getElementById('schedTeamA')?.value;
  const teamBId = document.getElementById('schedTeamB')?.value;
  if (!teamAId || !teamBId || teamAId === teamBId) {
    alert('Please select two different teams.');
    return;
  }
  const teamA = teamsList.find(t => t.id === teamAId);
  const teamB = teamsList.find(t => t.id === teamBId);

  const next = scheduleList.slice();
  next.push({
    id: 'MATCH-' + Date.now(),
    title: document.getElementById('schedTitle').value.trim() || `Match #${next.length + 1}`,
    overs: Number(document.getElementById('schedOvers').value) || 10,
    teamAId,
    teamAName: teamA ? teamA.name : teamAId,
    teamBId,
    teamBName: teamB ? teamB.name : teamBId,
    date: document.getElementById('schedDate').value.trim() || 'TBA',
    venue: document.getElementById('schedVenue').value.trim() || 'Mokamo Ground',
    status: 'UPCOMING'
  });

  try {
    const data = await apiRequest({ action: 'live_save_schedule', pin: scorerPin, schedule: next });
    scheduleList = data.schedule;
    populateScorerSetupDropdowns();
    renderScheduleView();
    alert('Match added to schedule!');
  } catch (e) {
    alert(e.message);
  }
}

function createEmptyInnings(batId, batName, bowlId, bowlName, batXI, bowlXI) {
  return {
    battingTeamId: batId,
    battingTeamName: batName,
    bowlingTeamId: bowlId,
    bowlingTeamName: bowlName,
    battingXI: batXI,
    bowlingXI: bowlXI,
    runs: 0,
    wickets: 0,
    balls: 0,
    extras: 0,
    wides: 0,
    noBalls: 0,
    legByes: 0,
    striker: batXI[0] || '',
    nonStriker: batXI[1] || '',
    currentBowler: bowlXI[0] || '',
    batters: {},
    bowlers: {},
    fow: [],
    thisOver: [],
    commentary: []
  };
}

async function startSelectedMatch() {
  const matchId = document.getElementById('startMatchSelect')?.value;
  const s = scheduleList.find(x => x.id === matchId);
  if (!s) return alert('Select a scheduled match first.');

  const parseXI = (txt) => txt.split(',').map(x => x.trim()).filter(Boolean);
  const xiA = parseXI(document.getElementById('xiTeamAText').value);
  const xiB = parseXI(document.getElementById('xiTeamBText').value);

  if (xiA.length < 2 || xiB.length < 2) {
    alert('Enter at least 2 players in both teams Playing XI.');
    return;
  }

  const tossId = document.getElementById('tossWinnerSelect').value;
  const tossDecision = document.getElementById('tossDecisionSelect').value;
  const tossWinnerName = tossId === s.teamAId ? s.teamAName : s.teamBName;

  const teamABatsFirst = (tossId === s.teamAId && tossDecision === 'Bat') ||
                         (tossId === s.teamBId && tossDecision === 'Bowl');

  const inn1 = teamABatsFirst
    ? createEmptyInnings(s.teamAId, s.teamAName, s.teamBId, s.teamBName, xiA, xiB)
    : createEmptyInnings(s.teamBId, s.teamBName, s.teamAId, s.teamAName, xiB, xiA);

  const matchObj = {
    id: s.id,
    title: s.title,
    date: s.date,
    venue: s.venue,
    overs: s.overs,
    teamAId: s.teamAId,
    teamAName: s.teamAName,
    teamBId: s.teamBId,
    teamBName: s.teamBName,
    xiA,
    xiB,
    tossWinnerId: tossId,
    tossWinnerName,
    tossDecision,
    status: 'LIVE',
    currentInnings: 1,
    innings1: inn1,
    innings2: null
  };

  viewingArchiveMatch = null;
  undoStack = [];
  await pushLiveMatch(matchObj);
  syncScorerActiveBox();
  alert('Match is now LIVE!');
}

function syncScorerActiveBox() {
  const noBox = document.getElementById('scorerNoMatch');
  const activeBox = document.getElementById('scorerActiveBox');
  if (!liveMatch || liveMatch.status === 'COMPLETED') {
    noBox?.classList.remove('hidden');
    activeBox?.classList.add('hidden');
    return;
  }
  noBox?.classList.add('hidden');
  activeBox?.classList.remove('hidden');

  const inn = liveMatch.currentInnings === 2 ? liveMatch.innings2 : liveMatch.innings1;
  if (!inn) return;

  const batOpts = (inn.battingXI || []).map(p => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');
  const bowlOpts = (inn.bowlingXI || []).map(p => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');

  const sEl = document.getElementById('scStriker');
  const nsEl = document.getElementById('scNonStriker');
  const bwEl = document.getElementById('scBowler');

  if (sEl) { sEl.innerHTML = batOpts; sEl.value = inn.striker || ''; }
  if (nsEl) { nsEl.innerHTML = batOpts; nsEl.value = inn.nonStriker || ''; }
  if (bwEl) { bwEl.innerHTML = bowlOpts; bwEl.value = inn.currentBowler || ''; }
}

async function updateActivePlayers() {
  if (!liveMatch) return;
  const inn = liveMatch.currentInnings === 2 ? liveMatch.innings2 : liveMatch.innings1;
  if (!inn) return;
  inn.striker = document.getElementById('scStriker').value;
  inn.nonStriker = document.getElementById('scNonStriker').value;
  inn.currentBowler = document.getElementById('scBowler').value;
  await pushLiveMatch(liveMatch);
}

function ensureBatter(inn, name) {
  if (!name) return null;
  if (!inn.batters[name]) {
    inn.batters[name] = { runs: 0, balls: 0, fours: 0, sixes: 0, outText: 'not out' };
  }
  return inn.batters[name];
}

function ensureBowler(inn, name) {
  if (!name) return null;
  if (!inn.bowlers[name]) {
    inn.bowlers[name] = { balls: 0, maidens: 0, runs: 0, wickets: 0 };
  }
  return inn.bowlers[name];
}

async function scoreBall(runs, type) {
  if (!liveMatch || liveMatch.status !== 'LIVE') return;
  const inn = liveMatch.currentInnings === 2 ? liveMatch.innings2 : liveMatch.innings1;
  if (!inn || !inn.striker || !inn.currentBowler) {
    return alert('Please select Striker and Bowler first.');
  }

  undoStack.push(JSON.stringify(liveMatch));
  if (undoStack.length > 20) undoStack.shift();

  const bat = ensureBatter(inn, inn.striker);
  const bw = ensureBowler(inn, inn.currentBowler);
  const isLegal = type === 'normal' || type === 'LB';

  inn.runs += runs;
  if (type === 'WD') { inn.extras += runs; inn.wides += runs; bw.runs += runs; }
  else if (type === 'NB') { inn.extras += runs; inn.noBalls += runs; bw.runs += runs; }
  else if (type === 'LB') { inn.extras += runs; inn.legByes += runs; bat.balls += 1; }
  else {
    bat.runs += runs;
    bat.balls += 1;
    bw.runs += runs;
    if (runs === 4) bat.fours += 1;
    if (runs === 6) bat.sixes += 1;
  }

  if (isLegal) {
    inn.balls += 1;
    bw.balls += 1;
  }

  const label = type === 'normal' ? (runs === 0 ? '•' : String(runs)) : `${runs}${type}`;
  inn.thisOver.push(label);

  const ovStr = formatOvers(inn.balls);
  inn.commentary.push({
    over: ovStr,
    text: `${inn.currentBowler} to ${inn.striker}, ${type === 'normal' ? (runs === 4 ? 'FOUR!' : runs === 6 ? 'SIX!' : runs + ' run(s)') : type + ' (' + runs + ')'}`
  });

  if (runs % 2 === 1 && type !== 'WD') {
    const tmp = inn.striker;
    inn.striker = inn.nonStriker;
    inn.nonStriker = tmp;
  }

  if (isLegal && inn.balls % 6 === 0) {
    const tmp = inn.striker;
    inn.striker = inn.nonStriker;
    inn.nonStriker = tmp;
    inn.thisOver = [];
    inn.commentary.push({ over: ovStr, text: `End of over ${Math.floor(inn.balls / 6)}. ${inn.battingTeamName} ${inn.runs}/${inn.wickets}` });
  }

  await pushLiveMatch(liveMatch);
  syncScorerActiveBox();
}

async function openWicketPrompt() {
  if (!liveMatch || liveMatch.status !== 'LIVE') return;
  const inn = liveMatch.currentInnings === 2 ? liveMatch.innings2 : liveMatch.innings1;
  if (!inn || !inn.striker || !inn.currentBowler) return;

  const how = prompt('How out? (e.g. b Bowler, c Fielder b Bowler, lbw, run out)', `b ${inn.currentBowler}`);
  if (how === null) return;

  const nextBatter = prompt('Next Batter Name (from Playing XI):', '');
  undoStack.push(JSON.stringify(liveMatch));

  const bat = ensureBatter(inn, inn.striker);
  const bw = ensureBowler(inn, inn.currentBowler);
  bat.balls += 1;
  bat.outText = how || `b ${inn.currentBowler}`;
  inn.balls += 1;
  inn.wickets += 1;
  bw.balls += 1;
  if (!how.toLowerCase().includes('run out')) bw.wickets += 1;

  const ovStr = formatOvers(inn.balls);
  inn.thisOver.push('W');
  inn.fow.push({ score: inn.runs, wicket: inn.wickets, batter: inn.striker, over: ovStr });
  inn.commentary.push({ over: ovStr, text: `WICKET! ${inn.striker} ${bat.outText} (${bat.runs} off ${bat.balls}b)` });

  if (nextBatter && nextBatter.trim()) {
    inn.striker = nextBatter.trim();
    ensureBatter(inn, inn.striker);
  }

  if (inn.balls % 6 === 0) {
    const tmp = inn.striker;
    inn.striker = inn.nonStriker;
    inn.nonStriker = tmp;
    inn.thisOver = [];
  }

  await pushLiveMatch(liveMatch);
  syncScorerActiveBox();
}

async function swapStrike() {
  if (!liveMatch) return;
  const inn = liveMatch.currentInnings === 2 ? liveMatch.innings2 : liveMatch.innings1;
  if (!inn) return;
  const tmp = inn.striker;
  inn.striker = inn.nonStriker;
  inn.nonStriker = tmp;
  await pushLiveMatch(liveMatch);
  syncScorerActiveBox();
}

async function undoLastBall() {
  if (undoStack.length === 0) return alert('Nothing to undo.');
  liveMatch = JSON.parse(undoStack.pop());
  await pushLiveMatch(liveMatch);
  syncScorerActiveBox();
}

async function switchToSecondInnings() {
  if (!liveMatch || liveMatch.currentInnings === 2) return;
  const i1 = liveMatch.innings1;
  liveMatch.innings2 = createEmptyInnings(
    i1.bowlingTeamId, i1.bowlingTeamName,
    i1.battingTeamId, i1.battingTeamName,
    i1.bowlingXI, i1.battingXI
  );
  liveMatch.currentInnings = 2;
  undoStack = [];
  await pushLiveMatch(liveMatch);
  syncScorerActiveBox();
  alert(`2nd Innings started! Target: ${i1.runs + 1}`);
}

async function finishAndSaveMatch() {
  if (!liveMatch) return;
  const i1 = liveMatch.innings1;
  const i2 = liveMatch.innings2;
  let defaultWinnerId = '';
  let defaultResult = 'Match Tied';

  if (i1 && i2) {
    if (i2.runs > i1.runs) {
      defaultWinnerId = i2.battingTeamId;
      defaultResult = `${i2.battingTeamName} won by ${Math.max(1, (i2.battingXI.length - 1) - i2.wickets)} wickets`;
    } else if (i1.runs > i2.runs) {
      defaultWinnerId = i1.battingTeamId;
      defaultResult = `${i1.battingTeamName} won by ${i1.runs - i2.runs} runs`;
    }
  }

  const resultText = prompt('Final Match Result Text:', defaultResult);
  if (resultText === null) return;
  const mom = prompt('Man of the Match:', '') || '';

  liveMatch.winnerId = defaultWinnerId;
  liveMatch.winnerName = defaultWinnerId === liveMatch.teamAId ? liveMatch.teamAName : (defaultWinnerId === liveMatch.teamBId ? liveMatch.teamBName : '');
  liveMatch.resultText = resultText;
  liveMatch.manOfTheMatch = mom;

  try {
    const data = await apiRequest({ action: 'live_finish_match', pin: scorerPin, match: liveMatch });
    liveMatch = data.liveMatch;
    scheduleList = data.schedule || scheduleList;
    matchHistory = data.history || matchHistory;
    renderActiveMatch();
    syncScorerActiveBox();
    alert('Match saved permanently to Google Sheets (MatchHistory)!');
  } catch (e) {
    alert(e.message);
  }
}

async function pushLiveMatch(matchObj) {
  try {
    const data = await apiRequest({ action: 'live_update_match', pin: scorerPin, match: matchObj });
    liveMatch = data.liveMatch;
    scheduleList = data.schedule || scheduleList;
    renderActiveMatch();
  } catch (e) {
    alert(e.message);
  }
}

/* =====================================================================
   AUTO SYNC (2s)
===================================================================== */
async function syncLiveCenter() {
  try {
    const data = await apiRequest({ action: 'live_get' });
    const sig = JSON.stringify({
      u: data.liveMatch && data.liveMatch.updatedAt,
      s: (data.schedule || []).length,
      h: (data.history || []).length
    });
    if (sig !== lastLiveSignature) {
      lastLiveSignature = sig;
      liveMatch = data.liveMatch;
      scheduleList = data.schedule || [];
      matchHistory = data.history || [];
      teamsList = data.teams || [];
      auctionResults = data.auctionResults || {};

      if (currentMainTab === 'match' && !viewingArchiveMatch) renderActiveMatch();
      if (currentMainTab === 'schedule') renderScheduleView();
      if (currentMainTab === 'points') renderPointsTable();
      if (currentMainTab === 'leaders') renderLeaderboard();
      if (currentMainTab === 'history') renderHistoryView();
      if (scorerPin) populateScorerSetupDropdowns();
    }
  } catch (e) {
    console.warn('Live sync paused:', e.message);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  syncLiveCenter();
  setInterval(syncLiveCenter, 2500);
});
