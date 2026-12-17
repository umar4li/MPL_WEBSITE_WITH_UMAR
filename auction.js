/* =====================================================================
   MOKAMO PREMIER LEAGUE - SEASON 2 / 2027
   LIVE AUCTION ENGINE (COINS-BASED)
===================================================================== */

const API_URL =
  'https://script.google.com/macros/s/AKfycbxhXLRdU-0Ft9-KJBUkxBREQxNLPHxK8tKj6Y-wmL6mdMFRDkaGrGTmn-GzY2PeH003/exec';

const EMAILJS_PUBLIC_KEY  = 'HAAG1uFdaMt33DEPj';
const EMAILJS_SERVICE_ID  = 'service_tz3yoya';
const EMAILJS_TEMPLATE_ID = 'template_kwpqnfu';

if (window.emailjs && EMAILJS_PUBLIC_KEY) {
  emailjs.init(EMAILJS_PUBLIC_KEY);
}

/* =====================================================================
   OPTIONAL: DEFAULT TEAMS & COINS PURSE
   Jab sari teams ke final coins purse aa jayein, aap yahan bhi fill kar
   sakte hain YA directly Auctioneer Panel UI se add/save kar sakte hain.
===================================================================== */
const DEFAULT_TEAMS = [
  // Example:
  // { id: 'TEAM-1', name: 'Team 1', purseCoins: 0, color: '#E8B83A' },
  // { id: 'TEAM-2', name: 'Team 2', purseCoins: 0, color: '#10B981' },
];

let auctionState = {
  teams: [],
  currentPlayer: null,
  basePrice: 100,
  currentBid: 0,
  highestBidderId: '',
  highestBidderName: '',
  status: 'IDLE',
  bidHistory: [],
  results: {},
  updatedAt: ''
};

let allPlayers = [];
let adminPin = '';
let currentTab = 'stage';
let poolFilter = 'upcoming';
let lastStateSignature = '';
let lastBidSoundKey = '';
let editableTeams = [];

/* =====================================================================
   SOUND EFFECTS (WEB AUDIO API - NO EXTERNAL FILES)
===================================================================== */
function playTone(freq, duration, type = 'triangle') {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  } catch (e) {
    // Ignore autoplay restrictions
  }
}

function playBidSound() {
  playTone(660, 0.12, 'triangle');
}

function playSoldSound() {
  playTone(523, 0.12, 'triangle');
  setTimeout(() => playTone(659, 0.14, 'triangle'), 110);
  setTimeout(() => playTone(784, 0.25, 'triangle'), 220);
}

/* =====================================================================
   API HELPERS
===================================================================== */
async function apiRequest(payload) {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!data.ok) {
    throw new Error(data.error || 'Server error');
  }
  return data;
}

function driveImgUrl(url) {
  if (!url) return '';
  const m = String(url).match(/\/d\/([a-zA-Z0-9_-]+)/) || String(url).match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (m && m[1]) {
    return `https://drive.google.com/thumbnail?id=${m[1]}&sz=w600`;
  }
  return url;
}

function teamBadgeHtml(team, small = false) {
  if (team && team.logoUrl) {
    const cls = small ? 'team-logo-sm' : 'team-logo-img';
    return `<img class="${cls}" src="${escapeHtml(driveImgUrl(team.logoUrl))}" alt="${escapeHtml(team.name || '')}" onerror="this.style.display='none'">`;
  }
  const color = (team && team.color) || '#E8B83A';
  return `<span class="team-dot" style="background:${escapeHtml(color)}"></span>`;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}

/* =====================================================================
   NAVIGATION TABS
===================================================================== */
function showAuctionTab(tab) {
  currentTab = tab;
  ['stage', 'squads', 'pool', 'control'].forEach(t => {
    document.getElementById(t + 'View')?.classList.toggle('hidden', t !== tab);
    const btnId = 'tab' + t.charAt(0).toUpperCase() + t.slice(1);
    document.getElementById(btnId)?.classList.toggle('active', t === tab);
  });

  if (tab === 'squads') renderSquadsView();
  if (tab === 'pool') renderPoolView();
}

/* =====================================================================
   CALCULATE TEAM SPENT & REMAINING COINS
===================================================================== */
function getTeamStats(team) {
  const results = Object.values(auctionState.results || {});
  const boughtPlayers = results.filter(
    r => r.status === 'SOLD' && r.teamId === team.id
  );
  const spent = boughtPlayers.reduce((sum, p) => sum + (Number(p.soldCoins) || 0), 0);
  const purse = Number(team.purseCoins) || 0;
  const remaining = Math.max(0, purse - spent);
  return { boughtPlayers, spent, purse, remaining };
}

/* =====================================================================
   RENDER LIVE STAGE
===================================================================== */
function renderStageView() {
  const pill = document.getElementById('liveStatusPill');
  const statusText = document.getElementById('liveStatusText');
  const stamp = document.getElementById('stampOverlay');
  const emptyBox = document.getElementById('stageEmpty');
  const playerBox = document.getElementById('stagePlayer');

  const st = auctionState.status || 'IDLE';
  if (pill && statusText) {
    pill.classList.toggle('is-live', st === 'LIVE');
    statusText.textContent = st === 'LIVE' ? 'BIDDING LIVE' : st;
  }

  if (stamp) {
    stamp.classList.add('hidden');
    stamp.classList.remove('sold', 'unsold');
    if (st === 'SOLD') {
      stamp.textContent = 'SOLD!';
      stamp.classList.add('sold');
      stamp.classList.remove('hidden');
    } else if (st === 'UNSOLD') {
      stamp.textContent = 'UNSOLD';
      stamp.classList.add('unsold');
      stamp.classList.remove('hidden');
    }
  }

  document.getElementById('stageBasePrice').textContent = (auctionState.basePrice || 0) + ' Coins';

  const p = auctionState.currentPlayer;
  if (!p) {
    emptyBox?.classList.remove('hidden');
    playerBox?.classList.add('hidden');
  } else {
    emptyBox?.classList.add('hidden');
    playerBox?.classList.remove('hidden');

    const fullName = ((p.firstName || '') + ' ' + (p.lastName || '')).trim() || 'Player';
    document.getElementById('stageName').textContent = fullName;
    document.getElementById('stageRole').textContent = p.role || 'PLAYER';
    document.getElementById('stageJersey').textContent = '#' + (p.jersey || '-');
    document.getElementById('stageAge').textContent = p.age || '-';
    document.getElementById('stageCity').textContent = p.city || '-';
    document.getElementById('stageCurrentBid').textContent = auctionState.currentBid || 0;
    document.getElementById('stageLeadingTeam').textContent =
      auctionState.highestBidderName || 'No Bids Yet';

    const leadingLogo = document.getElementById('stageLeadingLogo');
    const leadingTeam = (auctionState.teams || []).find(t => t.id === auctionState.highestBidderId);
    if (leadingLogo) {
      if (leadingTeam && leadingTeam.logoUrl) {
        leadingLogo.src = driveImgUrl(leadingTeam.logoUrl);
        leadingLogo.alt = leadingTeam.name || '';
        leadingLogo.classList.remove('hidden');
      } else {
        leadingLogo.classList.add('hidden');
        leadingLogo.removeAttribute('src');
      }
    }

    const stageCardAction = document.getElementById('stageCardAction');
    if (stageCardAction) {
      stageCardAction.classList.toggle('hidden', st !== 'SOLD' && st !== 'UNSOLD');
    }

    const resultActions = document.getElementById('auctionResultActions');
    if (resultActions) {
      resultActions.classList.toggle('hidden', st !== 'SOLD' && st !== 'UNSOLD');
    }

    const photoFrame = document.getElementById('stagePhotoFrame');
    if (photoFrame) {
      const imgSrc = driveImgUrl(p.playerPhotoUrl);
      if (imgSrc) {
        photoFrame.innerHTML = `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(fullName)}" onerror="this.parentElement.innerHTML='<div class=player-initials>${escapeHtml(fullName.slice(0,2).toUpperCase())}</div>'">`;
      } else {
        photoFrame.innerHTML = `<div class="player-initials">${escapeHtml(fullName.slice(0, 2).toUpperCase())}</div>`;
      }
    }
  }

  // Bid Feed
  const feed = document.getElementById('bidFeed');
  const history = auctionState.bidHistory || [];
  if (feed) {
    if (history.length === 0) {
      feed.innerHTML = '<div style="color:var(--muted);font-size:13px;text-align:center;margin-top:40px;">No bids placed on current player yet.</div>';
    } else {
      feed.innerHTML = history
        .slice()
        .reverse()
        .map(b => {
          const bTeam = (auctionState.teams || []).find(t => t.id === b.teamId);
          const logoUrl = b.teamLogo || (bTeam && bTeam.logoUrl) || '';
          const badge = logoUrl
            ? `<img class="team-logo-sm" src="${escapeHtml(driveImgUrl(logoUrl))}" alt="" onerror="this.style.display='none'">`
            : `<span class="team-dot" style="background:${escapeHtml((bTeam && bTeam.color) || '#E8B83A')}"></span>`;
          return `
            <div class="feed-item">
              <div style="display:flex;align-items:center;gap:9px;">
                ${badge}
                <div>
                  <strong>${escapeHtml(b.teamName)}</strong>
                  <div style="font-size:11px;color:var(--muted);">${escapeHtml(b.time || '')}</div>
                </div>
              </div>
              <div class="feed-coins">${escapeHtml(b.coins)} Coins</div>
            </div>
          `;
        }).join('');
    }
  }

  // Teams Purse Strip
  const teams = auctionState.teams || [];
  document.getElementById('teamsSummaryCount').textContent = teams.length + ' Teams';
  const strip = document.getElementById('teamsPurseStrip');
  if (strip) {
    if (teams.length === 0) {
      strip.innerHTML = '<div class="panel" style="grid-column:1/-1;text-align:center;color:var(--muted);padding:18px;">Teams & Coins Purse abhi set nahi kiye gaye hain (Auctioneer Panel se add karein).</div>';
    } else {
      strip.innerHTML = teams.map(t => {
        const stats = getTeamStats(t);
        const isLeading = auctionState.highestBidderId === t.id && st === 'LIVE';
        return `
          <div class="team-purse-card ${isLeading ? 'is-leading' : ''}">
            <div class="team-purse-head">
              ${teamBadgeHtml(t, true)}
              <span class="team-purse-name">${escapeHtml(t.name)}</span>
            </div>
            <div class="team-purse-coins">${stats.remaining} <small style="font-size:12px;color:var(--muted);">COINS LEFT</small></div>
            <div class="team-purse-sub">Purse: ${stats.purse} · Players: ${stats.boughtPlayers.length}</div>
          </div>
        `;
      }).join('');
    }
  }
}

/* =====================================================================
   RENDER TEAM SQUADS VIEW
===================================================================== */
function renderSquadsView() {
  const grid = document.getElementById('squadsGrid');
  if (!grid) return;

  const teams = auctionState.teams || [];
  if (teams.length === 0) {
    grid.innerHTML = '<div class="panel" style="grid-column:1/-1;text-align:center;color:var(--muted);">No teams configured yet.</div>';
    return;
  }

  grid.innerHTML = teams.map(t => {
    const stats = getTeamStats(t);
    const roleCounts = ['Batsman', 'Bowler', 'All-rounder', 'Hitter', 'Wicketkeeper']
      .map(role => {
        const c = stats.boughtPlayers.filter(p => String(p.role || '').toLowerCase() === role.toLowerCase()).length;
        return c > 0 ? `${role}: ${c}` : '';
      })
      .filter(Boolean)
      .join(' · ');

    const playersHtml = stats.boughtPlayers.length === 0
      ? '<div style="color:var(--muted);font-size:13px;padding:12px 0;">No players bought yet.</div>'
      : stats.boughtPlayers.map((p, idx) => `
          <div class="squad-player-row">
            <div>
              <strong>${idx + 1}. ${escapeHtml(p.playerName)}</strong>
              <span style="font-size:11.5px;color:var(--muted);"> · #${escapeHtml(p.jersey || '-')} · ${escapeHtml(p.role || '-')}</span>
            </div>
            <strong style="color:var(--gold-light);">${escapeHtml(p.soldCoins)} Coins</strong>
          </div>
        `).join('');

    return `
      <div class="squad-card">
        <div class="squad-header">
          <div>
            <div style="display:flex;align-items:center;gap:8px;">
              ${teamBadgeHtml(t, true)}
              <h3 style="font-family:'Oswald',sans-serif;font-size:20px;margin:0;">${escapeHtml(t.name)}</h3>
            </div>
            <div style="font-size:12px;color:var(--muted);margin-top:3px;">
              Purse: ${stats.purse} · Spent: ${stats.spent} · Players: ${stats.boughtPlayers.length}
            </div>
            ${roleCounts ? `<div style="font-size:11px;color:var(--gold-light);margin-top:3px;">${escapeHtml(roleCounts)}</div>` : ''}
          </div>
          <div style="text-align:right;">
            <div style="font-family:'Oswald',sans-serif;font-size:20px;color:var(--emerald);">${stats.remaining}</div>
            <div style="font-size:10px;color:var(--muted);text-transform:uppercase;">Coins Left</div>
          </div>
        </div>
        ${playersHtml}
      </div>
    `;
  }).join('');
}

/* =====================================================================
   RENDER PLAYERS POOL VIEW
===================================================================== */
function setPoolFilter(filter) {
  poolFilter = filter;
  document.getElementById('poolUpcoming')?.classList.toggle('active', filter === 'upcoming');
  document.getElementById('poolSold')?.classList.toggle('active', filter === 'sold');
  document.getElementById('poolUnsold')?.classList.toggle('active', filter === 'unsold');
  renderPoolView();
}

function renderPoolView() {
  const grid = document.getElementById('poolGrid');
  if (!grid) return;

  const roleFilter = (document.getElementById('poolRoleFilter')?.value || 'all').toLowerCase();
  const results = auctionState.results || {};
  const list = allPlayers.filter(p => {
    if (roleFilter !== 'all' && String(p.role || '').toLowerCase() !== roleFilter) {
      return false;
    }
    const res = results[p.id];
    if (poolFilter === 'upcoming') return !res;
    if (poolFilter === 'sold') return res && res.status === 'SOLD';
    if (poolFilter === 'unsold') return res && res.status === 'UNSOLD';
    return true;
  });

  if (list.length === 0) {
    grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:var(--muted);padding:24px;">No players in this category.</div>';
    return;
  }

  grid.innerHTML = list.map(p => {
    const fullName = ((p.firstName || '') + ' ' + (p.lastName || '')).trim();
    const res = results[p.id];
    const imgSrc = driveImgUrl(p.playerPhotoUrl);
    const statusLine = res
      ? (res.status === 'SOLD'
          ? `<span class="badge paid">${escapeHtml(res.teamName)} · ${escapeHtml(res.soldCoins)} Coins</span>`
          : '<span class="badge pending">Unsold</span>')
      : `<span style="font-size:11.5px;color:var(--muted);">${p.paid ? 'Verified' : 'Pending Fee'}</span>`;

    return `
      <div class="pool-card">
        <img class="pool-avatar" src="${escapeHtml(imgSrc)}" alt="" onerror="this.style.visibility='hidden'">
        <div style="min-width:0;">
          <div style="font-weight:700;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(fullName)}</div>
          <div style="font-size:11.5px;color:var(--muted);margin-bottom:5px;">#${escapeHtml(p.jersey || '-')} · ${escapeHtml(p.role || '-')}</div>
          ${statusLine}
        </div>
      </div>
    `;
  }).join('');
}

/* =====================================================================
   AUCTIONEER CONTROLS
===================================================================== */
async function unlockAuctioneer() {
  const pinInput = document.getElementById('auctionPin');
  const btn = document.getElementById('auctionLoginBtn');
  const pin = pinInput ? pinInput.value.trim() : '';
  if (!pin) return;

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Checking...';
  }

  try {
    // Validate PIN via list action
    await apiRequest({ action: 'list', pin: pin });
    adminPin = pin;

    document.getElementById('auctionLoginCard')?.classList.add('hidden');
    document.getElementById('auctionControlPanel')?.classList.remove('hidden');

    editableTeams = (auctionState.teams && auctionState.teams.length > 0)
      ? JSON.parse(JSON.stringify(auctionState.teams))
      : JSON.parse(JSON.stringify(DEFAULT_TEAMS));

    renderTeamEditor();
    renderPlayerDropdown();
    renderBidTeamButtons();
  } catch (e) {
    alert(e.message || 'Wrong PIN.');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Unlock Auctioneer';
    }
  }
}

function renderTeamEditor() {
  const box = document.getElementById('teamEditorList');
  if (!box) return;

  if (editableTeams.length === 0) {
    box.innerHTML = '<div style="color:var(--muted);font-size:13px;padding:12px 0;">No teams added yet. Click "+ Add Team" above.</div>';
    return;
  }

  box.innerHTML = editableTeams.map((t, idx) => `
    <div class="team-editor-row">
      <input type="color" value="${escapeHtml(t.color || '#E8B83A')}" onchange="editableTeams[${idx}].color = this.value">
      <input type="text" value="${escapeHtml(t.name)}" placeholder="Team Name" oninput="editableTeams[${idx}].name = this.value">
      <input type="number" value="${Number(t.purseCoins) || 0}" placeholder="Coins Purse" min="0" oninput="editableTeams[${idx}].purseCoins = Number(this.value) || 0">
      <input type="text" value="${escapeHtml(t.logoUrl || '')}" placeholder="Logo URL (optional)" oninput="editableTeams[${idx}].logoUrl = this.value">
      <button type="button" class="mini-btn" style="background:var(--danger-soft);color:#fca5a5;" onclick="removeTeamRow(${idx})">✕</button>
    </div>
  `).join('');
}

function addTeamRow() {
  const colors = ['#E8B83A', '#10B981', '#3B82F6', '#EC4899', '#F97316', '#8B5CF6'];
  const idx = editableTeams.length + 1;
  editableTeams.push({
    id: 'TEAM-' + Date.now() + '-' + idx,
    name: 'Team ' + idx,
    purseCoins: 0,
    color: colors[(idx - 1) % colors.length],
    logoUrl: ''
  });
  renderTeamEditor();
}

function removeTeamRow(idx) {
  editableTeams.splice(idx, 1);
  renderTeamEditor();
}

async function saveTeamsConfig() {
  if (!adminPin) return;
  try {
    const data = await apiRequest({
      action: 'auction_save_teams',
      pin: adminPin,
      teams: editableTeams
    });
    auctionState = data.state;
    renderStageView();
    renderBidTeamButtons();
    alert('Teams & Coins Purse saved!');
  } catch (e) {
    alert(e.message);
  }
}

function renderPlayerDropdown() {
  const select = document.getElementById('playerSelect');
  if (!select) return;
  const includeUnpaid = document.getElementById('includeUnpaidToggle')?.checked;
  const roleFilter = (document.getElementById('auctionRoleFilter')?.value || 'all').toLowerCase();
  const results = auctionState.results || {};

  const available = allPlayers.filter(p => {
    if (results[p.id]) return false;
    if (!includeUnpaid && !p.paid) return false;
    if (roleFilter !== 'all' && String(p.role || '').toLowerCase() !== roleFilter) return false;
    return true;
  });

  if (available.length === 0) {
    select.innerHTML = '<option value="">No available players</option>';
    return;
  }

  select.innerHTML = available.map(p => {
    const name = ((p.firstName || '') + ' ' + (p.lastName || '')).trim();
    return `<option value="${escapeHtml(p.id)}">${escapeHtml(name)} (#${escapeHtml(p.jersey || '-')} · ${escapeHtml(p.role || '-')})</option>`;
  }).join('');
}

async function sendSelectedPlayerToStage() {
  const select = document.getElementById('playerSelect');
  const basePrice = Number(document.getElementById('basePriceInput')?.value) || 0;
  const playerId = select ? select.value : '';
  const player = allPlayers.find(p => p.id === playerId);
  if (!player) {
    alert('Please select an available player.');
    return;
  }

  try {
    const data = await apiRequest({
      action: 'auction_update_state',
      pin: adminPin,
      state: {
        currentPlayer: player,
        basePrice: basePrice,
        currentBid: basePrice,
        highestBidderId: '',
        highestBidderName: '',
        status: 'LIVE',
        bidHistory: []
      }
    });
    auctionState = data.state;
    renderStageView();
    renderBidTeamButtons();
  } catch (e) {
    alert(e.message);
  }
}

function pickNextPlayer() {
  const select = document.getElementById('playerSelect');
  if (!select || select.options.length === 0 || !select.options[0].value) {
    alert('No more available players in the pool.');
    return;
  }
  select.selectedIndex = 0;
  sendSelectedPlayerToStage();
}

function renderBidTeamButtons() {
  const box = document.getElementById('bidTeamButtons');
  if (!box) return;
  const teams = auctionState.teams || [];
  if (teams.length === 0) {
    box.innerHTML = '<div style="grid-column:1/-1;color:var(--muted);font-size:12.5px;">Add & Save Teams on the right panel first.</div>';
    return;
  }

  const isLive = auctionState.status === 'LIVE' && auctionState.currentPlayer;
  box.innerHTML = teams.map(t => {
    const stats = getTeamStats(t);
    return `
      <button type="button" class="team-bid-btn" ${isLive ? '' : 'disabled'} onclick="placeBidForTeam('${escapeHtml(t.id)}')">
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;">
          ${teamBadgeHtml(t, true)}
          <strong style="font-size:13.5px;">${escapeHtml(t.name)}</strong>
        </div>
        <div style="font-size:11.5px;color:var(--muted);">Left: <strong style="color:var(--gold-light);">${stats.remaining} Coins</strong></div>
      </button>
    `;
  }).join('');
}

async function placeBidForTeam(teamId) {
  if (auctionState.status !== 'LIVE' || !auctionState.currentPlayer) return;
  const team = (auctionState.teams || []).find(t => t.id === teamId);
  if (!team) return;

  const customInput = document.getElementById('customBidCoins');
  const customVal = customInput && customInput.value !== '' ? Number(customInput.value) : null;
  const inc = Number(document.getElementById('bidIncrement')?.value) || 100;

  let nextBid;
  if (customVal !== null) {
    nextBid = customVal;
    customInput.value = '';
  } else if (!auctionState.highestBidderId) {
    nextBid = Number(auctionState.basePrice) || inc;
  } else {
    nextBid = (Number(auctionState.currentBid) || 0) + inc;
  }

  const stats = getTeamStats(team);
  if (stats.purse > 0 && nextBid > stats.remaining) {
    alert(`${team.name} only has ${stats.remaining} Coins left!`);
    return;
  }

  const history = (auctionState.bidHistory || []).slice();
  history.push({
    teamId: team.id,
    teamName: team.name,
    teamLogo: team.logoUrl || '',
    coins: nextBid,
    time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  });

  try {
    const data = await apiRequest({
      action: 'auction_update_state',
      pin: adminPin,
      state: {
        currentBid: nextBid,
        highestBidderId: team.id,
        highestBidderName: team.name,
        bidHistory: history
      }
    });
    auctionState = data.state;
    playBidSound();
    renderStageView();
    renderBidTeamButtons();
  } catch (e) {
    alert(e.message);
  }
}

async function undoLastBid() {
  const history = (auctionState.bidHistory || []).slice();
  if (history.length === 0) return;
  history.pop();

  const last = history[history.length - 1];
  try {
    const data = await apiRequest({
      action: 'auction_update_state',
      pin: adminPin,
      state: {
        currentBid: last ? last.coins : (auctionState.basePrice || 0),
        highestBidderId: last ? last.teamId : '',
        highestBidderName: last ? last.teamName : '',
        bidHistory: history
      }
    });
    auctionState = data.state;
    renderStageView();
    renderBidTeamButtons();
  } catch (e) {
    alert(e.message);
  }
}

async function finalizeCurrentPlayer(status) {
  const p = auctionState.currentPlayer;
  if (!p) return;

  if (status === 'SOLD' && !auctionState.highestBidderId) {
    alert('Cannot mark SOLD without a bidding team!');
    return;
  }

  const fullName = ((p.firstName || '') + ' ' + (p.lastName || '')).trim();
  const record = {
    playerId: p.id,
    playerName: fullName,
    role: p.role || '',
    jersey: p.jersey || '',
    city: p.city || '',
    playerPhotoUrl: p.playerPhotoUrl || '',
    status: status,
    teamId: status === 'SOLD' ? auctionState.highestBidderId : '',
    teamName: status === 'SOLD' ? auctionState.highestBidderName : '',
    soldCoins: status === 'SOLD' ? (Number(auctionState.currentBid) || 0) : 0
  };

  try {
    const data = await apiRequest({
      action: 'auction_finalize',
      pin: adminPin,
      record: record
    });
    auctionState = data.state;
    if (status === 'SOLD') playSoldSound();
    notifyPlayerAuctionByEmail(p, record);
    renderStageView();
    renderPlayerDropdown();
    renderBidTeamButtons();
  } catch (e) {
    alert(e.message);
  }
}

function notifyPlayerAuctionByEmail(player, record) {
  if (!window.emailjs || !player || !player.email) return;
  const msg = record.status === 'SOLD'
    ? `Congratulations ${record.playerName}! You are SOLD to ${record.teamName} for ${record.soldCoins} Coins in MPL Season 2.`
    : `Hi ${record.playerName}, your MPL Season 2 Auction status is UNSOLD.`;

  emailjs.send(EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, {
    to_email: player.email,
    registration_id: record.playerId,
    player_name: record.playerName,
    jersey: record.jersey,
    role: record.role,
    city: record.city,
    amount: record.soldCoins + ' Coins (' + record.status + ')',
    payment_ref: record.teamName || record.status,
    registered_at: new Date().toISOString(),
    message: msg
  }).catch(err => console.warn('Player auction email failed:', err));
}

async function downloadAuctionResultCard() {
  const p = auctionState.currentPlayer;
  if (!p) return;

  const fullName = ((p.firstName || '') + ' ' + (p.lastName || '')).trim() || 'Player';
  const st = auctionState.status === 'SOLD' ? 'SOLD' : 'UNSOLD';
  const teamName = auctionState.highestBidderName || '-';
  const coins = Number(auctionState.currentBid) || 0;

  const canvas = document.createElement('canvas');
  canvas.width = 880;
  canvas.height = 480;
  const ctx = canvas.getContext('2d');

  // Background
  ctx.fillStyle = '#0b0e14';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Outer Gold Border
  ctx.strokeStyle = '#e8b83a';
  ctx.lineWidth = 6;
  ctx.strokeRect(14, 14, canvas.width - 28, canvas.height - 28);

  // Header bar
  ctx.fillStyle = '#151a24';
  ctx.fillRect(17, 17, canvas.width - 34, 84);

  ctx.fillStyle = '#e8b83a';
  ctx.font = 'bold 28px Oswald, sans-serif';
  ctx.fillText('MOKAMO PREMIER LEAGUE · SEASON 2 (2027)', 42, 62);

  ctx.fillStyle = '#9aa3b2';
  ctx.font = 'bold 16px Inter, sans-serif';
  ctx.fillText('OFFICIAL LIVE AUCTION RESULT', 42, 88);

  // SOLD / UNSOLD Stamp
  ctx.save();
  ctx.translate(725, 138);
  ctx.rotate(-0.12);
  ctx.strokeStyle = st === 'SOLD' ? '#10b981' : '#ef4444';
  ctx.lineWidth = 4;
  ctx.strokeRect(-95, -28, 190, 56);
  ctx.fillStyle = st === 'SOLD' ? '#10b981' : '#fca5a5';
  ctx.font = 'bold 34px Oswald, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(st + (st === 'SOLD' ? '!' : ''), 0, 12);
  ctx.restore();

  // Player Name & Specs
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8f5ec';
  ctx.font = 'bold 42px Oswald, sans-serif';
  ctx.fillText(fullName.toUpperCase(), 265, 192);

  ctx.fillStyle = '#e8b83a';
  ctx.font = 'bold 22px Oswald, sans-serif';
  ctx.fillText(
    `${(p.role || 'PLAYER').toUpperCase()}  |  JERSEY #${p.jersey || '-'}  |  ${(p.city || '-').toUpperCase()}`,
    265,
    232
  );

  // Result Box
  ctx.fillStyle = '#141821';
  ctx.fillRect(265, 265, 565, 115);
  ctx.strokeStyle = st === 'SOLD' ? '#10b981' : '#ef4444';
  ctx.lineWidth = 2;
  ctx.strokeRect(265, 265, 565, 115);

  if (st === 'SOLD') {
    ctx.fillStyle = '#9aa3b2';
    ctx.font = 'bold 15px Inter, sans-serif';
    ctx.fillText('SOLD TO TEAM', 290, 298);
    ctx.fillText('FINAL BID', 610, 298);

    ctx.fillStyle = '#10b981';
    ctx.font = 'bold 34px Oswald, sans-serif';
    ctx.fillText(teamName.toUpperCase(), 290, 345);

    ctx.fillStyle = '#e8b83a';
    ctx.fillText(coins + ' COINS', 610, 345);
  } else {
    ctx.fillStyle = '#fca5a5';
    ctx.font = 'bold 30px Oswald, sans-serif';
    ctx.fillText('PLAYER WENT UNSOLD IN THIS ROUND', 290, 332);
  }

  // Footer
  ctx.fillStyle = '#b68a1c';
  ctx.font = 'bold 15px Inter, sans-serif';
  ctx.fillText('Mokamo Premier League · Official Auction Card · credit@umar-risalat', 42, 434);

  const drawFallbackAvatar = () => {
    ctx.fillStyle = '#141821';
    ctx.fillRect(42, 134, 195, 246);
    ctx.strokeStyle = '#e8b83a';
    ctx.lineWidth = 3;
    ctx.strokeRect(42, 134, 195, 246);
    ctx.fillStyle = '#e8b83a';
    ctx.font = 'bold 58px Oswald, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(fullName.slice(0, 2).toUpperCase(), 140, 275);
    ctx.textAlign = 'left';
  };

  const triggerDownload = () => {
    try {
      const link = document.createElement('a');
      link.download = `MPL-${st}-${fullName.replace(/\s+/g, '-')}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch (err) {
      // If external Drive image tainted canvas, redraw with initials and export
      drawFallbackAvatar();
      const link = document.createElement('a');
      link.download = `MPL-${st}-${fullName.replace(/\s+/g, '-')}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    }
  };

  let imgSrc = '';
  if (p.playerPhotoUrl) {
    try {
      const imgRes = await apiRequest({ action: 'image_base64', url: p.playerPhotoUrl });
      imgSrc = imgRes.dataUrl || '';
    } catch (e) {
      imgSrc = '';
    }
  }

  if (imgSrc) {
    const img = new Image();
    img.onload = () => {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(42, 134, 195, 246, 14);
      ctx.clip();
      ctx.drawImage(img, 42, 134, 195, 246);
      ctx.restore();
      ctx.strokeStyle = '#e8b83a';
      ctx.lineWidth = 3;
      ctx.strokeRect(42, 134, 195, 246);
      triggerDownload();
    };
    img.onerror = () => {
      drawFallbackAvatar();
      triggerDownload();
    };
    img.src = imgSrc;
  } else {
    drawFallbackAvatar();
    triggerDownload();
  }
}

function shareResultOnWhatsApp() {
  const p = auctionState.currentPlayer;
  if (!p) return;

  const fullName = ((p.firstName || '') + ' ' + (p.lastName || '')).trim() || 'Player';
  const st = auctionState.status === 'SOLD' ? 'SOLD' : 'UNSOLD';
  const teamName = auctionState.highestBidderName || '-';
  const coins = Number(auctionState.currentBid) || 0;

  const text = st === 'SOLD'
    ? `🏏 *MOKAMO PREMIER LEAGUE - SEASON 2*\n\nCongratulations *${fullName}* (#${p.jersey || '-'}, ${p.role || '-'})!\n\n✅ Status: *SOLD!*\n🏆 Team: *${teamName}*\n🪙 Final Bid: *${coins} Coins*\n\nApna Official Auction Card website ke Check Status tab se download karein!`
    : `🏏 *MOKAMO PREMIER LEAGUE - SEASON 2*\n\nHi *${fullName}* (#${p.jersey || '-'}),\n\nAuction Status: *UNSOLD* in this round.`;

  const phone = String(p.phone || '').replace(/\D/g, '');
  const waTarget = phone.length === 10 ? `91${phone}` : '';
  const url = waTarget
    ? `https://wa.me/${waTarget}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;

  window.open(url, '_blank', 'noopener');
}

async function resetStage() {
  try {
    const data = await apiRequest({ action: 'auction_reset', pin: adminPin });
    auctionState = data.state;
    renderStageView();
    renderBidTeamButtons();
  } catch (e) {
    alert(e.message);
  }
}

async function clearAllAuctionData() {
  if (!confirm('Kya aap sach me saara test auction data (Sold/Unsold results, Team Squads, aur AuctionResults sheet) delete karke fresh start karna chahte hain?')) {
    return;
  }
  try {
    const data = await apiRequest({ action: 'auction_clear_all', pin: adminPin });
    auctionState = data.state;
    renderStageView();
    renderSquadsView();
    renderPoolView();
    renderPlayerDropdown();
    renderBidTeamButtons();
    alert('Saara auction data erase ho gaya! Ab fresh start kar sakte hain.');
  } catch (e) {
    alert(e.message);
  }
}

/* =====================================================================
   EXPORT AUCTION RESULTS CSV
===================================================================== */
function exportAuctionCSV() {
  const results = Object.values(auctionState.results || {});
  const headers = ['PlayerID', 'Name', 'Role', 'Jersey', 'Status', 'Team', 'SoldCoins', 'UpdatedAt'];
  const rows = results.map(r => [
    r.playerId, r.playerName, r.role, r.jersey, r.status, r.teamName || '-', r.soldCoins || 0, r.updatedAt || ''
  ]);
  const csv = headers.join(',') + '\n' +
    rows.map(row => row.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'mpl-auction-results-2027.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/* =====================================================================
   LIVE POLLING LOOP (1.5s)
===================================================================== */
async function syncAuctionLive() {
  try {
    const data = await apiRequest({ action: 'auction_get' });
    const next = data.state;
    const sig = JSON.stringify({
      u: next.updatedAt,
      b: next.currentBid,
      s: next.status,
      p: next.currentPlayer && next.currentPlayer.id
    });

    if (sig !== lastStateSignature) {
      lastStateSignature = sig;
      auctionState = next;

      const soundKey = `${next.status}-${next.currentBid}-${next.highestBidderId}`;
      if (lastBidSoundKey && soundKey !== lastBidSoundKey) {
        if (next.status === 'SOLD') playSoldSound();
        else if (next.status === 'LIVE' && next.highestBidderId) playBidSound();
      }
      lastBidSoundKey = soundKey;

      renderStageView();
      if (currentTab === 'squads') renderSquadsView();
      if (currentTab === 'pool') renderPoolView();
      if (adminPin) {
        renderPlayerDropdown();
        renderBidTeamButtons();
      }
    }
  } catch (e) {
    console.warn('Auction sync paused:', e.message);
  }
}

async function loadPlayersPool() {
  try {
    const data = await apiRequest({ action: 'auction_players' });
    allPlayers = data.players || [];
    if (currentTab === 'pool') renderPoolView();
    if (adminPin) renderPlayerDropdown();
  } catch (e) {
    console.warn('Could not load players pool:', e.message);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  syncAuctionLive();
  loadPlayersPool();
  setInterval(syncAuctionLive, 1500);
  setInterval(loadPlayersPool, 15000);
});
