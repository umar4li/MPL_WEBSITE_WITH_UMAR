/* =====================================================================
   MOKAMO PREMIER LEAGUE - SEASON 2 / 2027
   Google Apps Script backend.

   FEATURES:
   - Normalized alias matching (no duplicate columns)
   - LockService concurrency protection
   - Duplicate 10-digit phone number protection
   - Public registration status lookup (action: 'status')
   - Player photo & payment screenshot Drive upload
   - One-time fixExistingSheet() cleanup helper
===================================================================== */

const SPREADSHEET_ID = '1UKPZwXe22pI8A-Xk-qJT29IdqBloJJ4WfTpFkMmMPIc';

const SHEET_NAME = 'Registrations';
const AUCTION_RESULTS_SHEET = 'AuctionResults';
const MATCH_HISTORY_SHEET = 'MatchHistory';
const AUCTION_STATE_KEY = 'MPL_AUCTION_STATE_V1';
const LIVE_STATE_KEY = 'MPL_LIVE_MATCH_V1';
const SCHEDULE_STATE_KEY = 'MPL_MATCH_SCHEDULE_V1';
const ADMIN_PIN = 'MPL-MOKAMO';
const REGISTRATION_DEADLINE_ISO = '2027-01-21T23:59:59+05:30';

const PAYMENT_FOLDER_NAME = 'MPL Season 2 Payment Screenshots';
const PLAYER_PHOTO_FOLDER_NAME = 'MPL Season 2 Player Photos';

const HEADERS = [
  'id',
  'firstName',
  'lastName',
  'age',
  'jersey',
  'phone',
  'email',
  'role',
  'tshirt',
  'state',
  'city',
  'playerPhotoUrl',
  'playerPhotoName',
  'paymentRef',
  'screenshotUrl',
  'paymentScreenshotName',
  'amount',
  'paid',
  'paymentStatus',
  'registeredAt',
  'verifiedAt'
];

const HEADER_ALIASES = {
  id: ['id', 'registrationid'],
  firstName: ['firstname'],
  lastName: ['lastname'],
  age: ['age'],
  jersey: ['jersey', 'jerseynumber'],
  phone: ['phone', 'mobile', 'phonenumber'],
  email: ['email', 'emailaddress'],
  role: ['role'],
  tshirt: ['tshirt', 'tshirtsize'],
  state: ['state'],
  city: ['city'],
  playerPhotoUrl: ['playerphoto', 'playerphotourl'],
  playerPhotoName: ['playerphotoname'],
  paymentRef: ['paymentref', 'transactionid', 'utr'],
  screenshotUrl: ['screenshoturl', 'paymentscreenshot'],
  paymentScreenshotName: ['paymentscreenshotname'],
  amount: ['amount'],
  paid: ['paid'],
  paymentStatus: ['paymentstatus'],
  registeredAt: ['registeredat'],
  verifiedAt: ['verifiedat']
};


/* =====================================================================
   MAIN API
===================================================================== */

function doPost(e) {
  let result;

  try {
    const body = JSON.parse(e.postData.contents);

    if (body.action === 'submit') {
      result = handleSubmit(body.registration);
    } else if (body.action === 'status') {
      result = handleStatus(body.query);
    } else if (body.action === 'public_players') {
      result = handlePublicPlayers();
    } else if (body.action === 'update_registration') {
      result = handleUpdateRegistration(body.registration);
    } else if (body.action === 'delete_registration') {
      requirePin(body.pin);
      result = handleDeleteRegistration(body.id);
    } else if (body.action === 'image_base64') {
      result = handleImageBase64(body.url);
    } else if (body.action === 'list') {
      requirePin(body.pin);
      result = {
        registrations: listRegistrations()
      };
    } else if (body.action === 'verify') {
      requirePin(body.pin);
      result = handleVerify(body.id);
    } else if (body.action === 'unverify') {
      requirePin(body.pin);
      result = handleUnverify(body.id);
    } else if (body.action === 'auction_get') {
      result = handleAuctionGet();
    } else if (body.action === 'auction_players') {
      result = handleAuctionPlayers();
    } else if (body.action === 'auction_save_teams') {
      requirePin(body.pin);
      result = handleAuctionSaveTeams(body.teams);
    } else if (body.action === 'auction_update_state') {
      requirePin(body.pin);
      result = handleAuctionUpdateState(body.state);
    } else if (body.action === 'auction_finalize') {
      requirePin(body.pin);
      result = handleAuctionFinalize(body.record);
    } else if (body.action === 'auction_reset') {
      requirePin(body.pin);
      result = handleAuctionReset();
    } else if (body.action === 'auction_clear_all') {
      requirePin(body.pin);
      result = handleAuctionClearAll();
    } else if (body.action === 'live_get') {
      result = handleLiveGet();
    } else if (body.action === 'live_save_schedule') {
      requirePin(body.pin);
      result = handleLiveSaveSchedule(body.schedule);
    } else if (body.action === 'live_update_match') {
      requirePin(body.pin);
      result = handleLiveUpdateMatch(body.match);
    } else if (body.action === 'live_finish_match') {
      requirePin(body.pin);
      result = handleLiveFinishMatch(body.match);
    } else {
      throw new Error('Unknown action: ' + body.action);
    }

    return jsonResponse(Object.assign({ ok: true }, result));
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err.message
    });
  }
}


/* =====================================================================
   TEST API
===================================================================== */

function doGet(e) {
  return jsonResponse({
    ok: true,
    message: 'MPL registration API is running.'
  });
}


/* =====================================================================
   ADMIN PIN
===================================================================== */

function requirePin(pin) {
  if (String(pin || '').trim() !== ADMIN_PIN) {
    throw new Error('Invalid admin PIN.');
  }
}


/* =====================================================================
   HELPERS
===================================================================== */

function normalizeHeader(h) {
  return String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}


function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}


function findCol(normHeaders, aliases) {
  for (let i = 0; i < aliases.length; i++) {
    const idx = normHeaders.indexOf(aliases[i]);
    if (idx !== -1) return idx;
  }
  return -1;
}


function getCanonicalKeyForHeader(headerText) {
  const norm = normalizeHeader(headerText);
  if (!norm) return null;

  const keys = Object.keys(HEADER_ALIASES);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (HEADER_ALIASES[key].indexOf(norm) !== -1) {
      return key;
    }
  }
  return null;
}


/* =====================================================================
   GOOGLE SHEET
===================================================================== */

function getSheet() {
  if (!SPREADSHEET_ID || SPREADSHEET_ID === 'PASTE_YOUR_GOOGLE_SHEET_ID_HERE') {
    throw new Error('SPREADSHEET_ID is not set in Code.gs.');
  }

  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sheet = ss.getSheetByName(SHEET_NAME);

  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
    return sheet;
  }

  ensureHeaders(sheet);
  return sheet;
}


function ensureHeaders(sheet) {
  const lastColumn = Math.max(sheet.getLastColumn(), 1);
  const currentHeaders = sheet
    .getRange(1, 1, 1, lastColumn)
    .getValues()[0]
    .map(String);

  if (!currentHeaders.some(function(h) { return h.trim() !== ''; })) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
    return;
  }

  const normHeaders = currentHeaders.map(normalizeHeader);

  HEADERS.forEach(function(header) {
    const aliases = HEADER_ALIASES[header] || [normalizeHeader(header)];
    if (findCol(normHeaders, aliases) === -1) {
      sheet.getRange(1, sheet.getLastColumn() + 1).setValue(header);
      normHeaders.push(normalizeHeader(header));
    }
  });

  sheet.setFrozenRows(1);
}


/* =====================================================================
   SUBMIT REGISTRATION
===================================================================== */

function handleSubmit(reg) {
  if (new Date().getTime() > new Date(REGISTRATION_DEADLINE_ISO).getTime()) {
    throw new Error('Registrations closed on 21 January 2027.');
  }

  if (!reg || !reg.id) {
    throw new Error('Missing registration data.');
  }

  const phone = normalizePhone(reg.phone);
  if (phone.length !== 10) {
    throw new Error('Please provide a valid 10-digit phone number.');
  }

  const paymentRef = String(reg.paymentRef || '').trim();
  const paymentScreenshot = String(reg.paymentScreenshot || '').trim();

  if (!paymentScreenshot) {
    throw new Error(
      'Please upload the payment screenshot.'
    );
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const sheet = getSheet();
    const data = sheet.getDataRange().getValues();
    const normHeaders = data[0].map(normalizeHeader);
    const phoneCol = findCol(normHeaders, HEADER_ALIASES.phone);

    if (phoneCol !== -1 && data.length > 1) {
      for (let i = 1; i < data.length; i++) {
        if (normalizePhone(data[i][phoneCol]) === phone) {
          throw new Error('This phone number is already registered.');
        }
      }
    }

    let playerPhotoUrl = '';
    if (reg.playerPhoto) {
      playerPhotoUrl = saveImageToDrive(
        reg.playerPhoto,
        reg.id + '_player',
        reg.playerPhotoName || 'player-photo',
        PLAYER_PHOTO_FOLDER_NAME
      );
    }

    let paymentScreenshotUrl = '';
    if (reg.paymentScreenshot) {
      paymentScreenshotUrl = saveImageToDrive(
        reg.paymentScreenshot,
        reg.id + '_payment',
        reg.paymentScreenshotName || 'payment-screenshot',
        PAYMENT_FOLDER_NAME
      );
    }

    const valuesByKey = {
      id: reg.id,
      firstName: reg.firstName || '',
      lastName: reg.lastName || '',
      age: reg.age || '',
      jersey: reg.jersey || '',
      phone: phone,
      email: reg.email || '',
      role: reg.role || '',
      tshirt: reg.tshirt || '',
      state: reg.state || '',
      city: reg.city || '',
      playerPhotoUrl: playerPhotoUrl,
      playerPhotoName: reg.playerPhotoName || '',
      paymentRef: paymentRef,
      screenshotUrl: paymentScreenshotUrl,
      paymentScreenshotName: reg.paymentScreenshotName || '',
      amount: reg.amount !== undefined ? reg.amount : '',
      paid: false,
      paymentStatus: 'Pending',
      registeredAt: reg.registeredAt || new Date().toISOString(),
      verifiedAt: ''
    };

    const actualColumns = sheet.getLastColumn();
    const actualHeaders = sheet
      .getRange(1, 1, 1, actualColumns)
      .getValues()[0]
      .map(String);

    const actualRow = actualHeaders.map(function(h) {
      const key = getCanonicalKeyForHeader(h);
      if (key && valuesByKey[key] !== undefined && valuesByKey[key] !== null) {
        return valuesByKey[key];
      }
      return '';
    });

    sheet
      .getRange(sheet.getLastRow() + 1, 1, 1, actualRow.length)
      .setValues([actualRow]);

    return {
      id: reg.id,
      playerPhotoUrl: playerPhotoUrl,
      screenshotUrl: paymentScreenshotUrl
    };
  } finally {
    lock.releaseLock();
  }
}


/* =====================================================================
   PUBLIC STATUS LOOKUP (BY PHONE OR REGISTRATION ID)
===================================================================== */

function handleStatus(query) {
  const q = String(query || '').trim();
  if (!q) {
    throw new Error('Please enter your 10-digit phone number or Registration ID.');
  }

  const qPhone = normalizePhone(q);
  const qUpper = q.toUpperCase();
  const regs = listRegistrations();

  for (let i = 0; i < regs.length; i++) {
    const r = regs[i];
    const matchId = String(r.id || '').toUpperCase() === qUpper;
    const matchPhone = qPhone.length === 10 && normalizePhone(r.phone) === qPhone;

    if (matchId || matchPhone) {
      const aState = readAuctionState();
      const aRes = (aState.results && aState.results[r.id]) ? aState.results[r.id] : null;
      let teamLogo = '';
      if (aRes && aRes.teamId && Array.isArray(aState.teams)) {
        const t = aState.teams.find(function(tm) { return tm.id === aRes.teamId; });
        if (t && t.logoUrl) teamLogo = t.logoUrl;
      }

      return {
        registration: {
          id: r.id,
          firstName: r.firstName || '',
          lastName: r.lastName || '',
          age: r.age || '',
          jersey: r.jersey || '',
          phone: normalizePhone(r.phone),
          email: r.email || '',
          role: r.role || '',
          tshirt: r.tshirt || '',
          state: r.state || '',
          city: r.city || '',
          playerPhotoUrl: r.playerPhotoUrl || '',
          paid: Boolean(r.paid),
          paymentStatus: r.paymentStatus || 'Pending',
          registeredAt: r.registeredAt || '',
          auction: aRes ? {
            status: aRes.status,
            teamName: aRes.teamName || '',
            soldCoins: Number(aRes.soldCoins) || 0,
            teamLogo: teamLogo
          } : null
        }
      };
    }
  }

  throw new Error('No registration found for "' + q + '".');
}


function handlePublicPlayers() {
  const regs = listRegistrations();
  const players = regs
    .filter(function(r) { return Boolean(r.paid); })
    .map(function(r) {
      return {
        firstName: r.firstName || '',
        lastName: r.lastName || '',
        jersey: r.jersey || '',
        role: r.role || '',
        city: r.city || '',
        playerPhotoUrl: r.playerPhotoUrl || ''
      };
    });
  return { players: players };
}

function handleDeleteRegistration(id) {
  if (!id) {
    throw new Error('Missing registration id.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const sheet = getSheet();
    const data = sheet.getDataRange().getValues();
    if (data.length < 2) {
      throw new Error('Registration not found.');
    }

    const headers = data[0].map(normalizeHeader);
    const idCol = findCol(headers, HEADER_ALIASES.id);
    if (idCol === -1) {
      throw new Error('ID column missing.');
    }

    for (let i = 1; i < data.length; i++) {
      if (String(data[i][idCol]) === String(id)) {
        sheet.deleteRow(i + 1);
        return { id: id };
      }
    }

    throw new Error('Registration not found: ' + id);
  } finally {
    lock.releaseLock();
  }
}


/* =====================================================================
   UPDATE EXISTING REGISTRATION (BY ID + VERIFIED PHONE)
===================================================================== */

function handleUpdateRegistration(reg) {
  if (!reg || !reg.id) {
    throw new Error('Missing registration id.');
  }

  const verifyPhone = normalizePhone(reg.phone);
  if (verifyPhone.length !== 10) {
    throw new Error('Please provide your registered 10-digit phone number to edit.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const sheet = getSheet();
    const data = sheet.getDataRange().getValues();
    if (data.length < 2) {
      throw new Error('Registration not found.');
    }

    const headers = data[0].map(normalizeHeader);
    const idCol = findCol(headers, HEADER_ALIASES.id);
    const phoneCol = findCol(headers, HEADER_ALIASES.phone);

    if (idCol === -1 || phoneCol === -1) {
      throw new Error('Required columns missing.');
    }

    let rowIndex = -1;
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][idCol]) === String(reg.id)) {
        if (normalizePhone(data[i][phoneCol]) !== verifyPhone) {
          throw new Error('Phone number does not match this registration.');
        }
        rowIndex = i + 1;
        break;
      }
    }

    if (rowIndex === -1) {
      throw new Error('Registration not found: ' + reg.id);
    }

    let newPhotoUrl = '';
    if (reg.playerPhoto) {
      newPhotoUrl = saveImageToDrive(
        reg.playerPhoto,
        reg.id + '_player_' + Date.now(),
        reg.playerPhotoName || 'player-photo',
        PLAYER_PHOTO_FOLDER_NAME
      );
    }

    const updates = {
      firstName: reg.firstName,
      lastName: reg.lastName,
      age: reg.age,
      jersey: reg.jersey,
      email: reg.email,
      role: reg.role,
      tshirt: reg.tshirt,
      state: reg.state,
      city: reg.city
    };

    if (newPhotoUrl) {
      updates.playerPhotoUrl = newPhotoUrl;
      updates.playerPhotoName = reg.playerPhotoName || 'player-photo';
    }

    Object.keys(updates).forEach(function(key) {
      if (updates[key] === undefined) return;
      const colIdx = findCol(headers, HEADER_ALIASES[key] || [normalizeHeader(key)]);
      if (colIdx !== -1) {
        sheet.getRange(rowIndex, colIdx + 1).setValue(updates[key]);
      }
    });

    return {
      id: reg.id,
      playerPhotoUrl: newPhotoUrl || undefined
    };
  } finally {
    lock.releaseLock();
  }
}


/* =====================================================================
   FETCH DRIVE IMAGE AS BASE64 DATA URL (FOR PNG CARD CANVAS EXPORT)
===================================================================== */

function handleImageBase64(url) {
  if (!url) return { dataUrl: '' };
  const m = String(url).match(/\/d\/([a-zA-Z0-9_-]+)/) || String(url).match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (!m || !m[1]) return { dataUrl: '' };

  try {
    const file = DriveApp.getFileById(m[1]);
    const blob = file.getBlob();
    const mime = blob.getContentType() || 'image/jpeg';
    const b64 = Utilities.base64Encode(blob.getBytes());
    return { dataUrl: 'data:' + mime + ';base64,' + b64 };
  } catch (e) {
    return { dataUrl: '' };
  }
}


/* =====================================================================
   SAVE IMAGE TO GOOGLE DRIVE
===================================================================== */

function saveImageToDrive(dataUrl, id, filename, folderName) {
  const match = String(dataUrl).match(
    /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/
  );

  if (!match) {
    throw new Error('Invalid image data received.');
  }

  const contentType = match[1];
  const base64 = match[2];
  const bytes = Utilities.base64Decode(base64);

  const safeFilename = String(filename || 'image').replace(/[\\\/:*?"<>|]/g, '_');
  const blob = Utilities.newBlob(
    bytes,
    contentType,
    (id || 'MPL') + '_' + safeFilename
  );

  const folder = getOrCreateFolder(folderName);
  const file = folder.createFile(blob);

  file.setSharing(
    DriveApp.Access.ANYONE_WITH_LINK,
    DriveApp.Permission.VIEW
  );

  return file.getUrl();
}


/* =====================================================================
   CREATE / FIND GOOGLE DRIVE FOLDER
===================================================================== */

function getOrCreateFolder(folderName) {
  const folders = DriveApp.getFoldersByName(folderName);
  if (folders.hasNext()) {
    return folders.next();
  }
  return DriveApp.createFolder(folderName);
}


/* =====================================================================
   LIST ALL REGISTRATIONS
===================================================================== */

function listRegistrations() {
  const sheet = getSheet();
  const data = sheet.getDataRange().getValues();
  if (data.length < 2) return [];

  const headers = data[0].map(normalizeHeader);
  const registrations = [];

  data.slice(1).forEach(function(row) {
    const obj = {};

    Object.keys(HEADER_ALIASES).forEach(function(key) {
      const aliases = HEADER_ALIASES[key];
      for (let col = 0; col < headers.length; col++) {
        if (
          aliases.indexOf(headers[col]) !== -1 &&
          row[col] !== '' &&
          row[col] !== null &&
          row[col] !== undefined
        ) {
          obj[key] = row[col];
          break;
        }
      }
    });

    if (!obj.id) return;

    const status = String(obj.paymentStatus || '').toLowerCase();
    obj.paid =
      obj.paid === true ||
      String(obj.paid).toLowerCase() === 'true' ||
      status === 'paid';

    obj.paymentStatus = obj.paid ? 'Paid' : (obj.paymentStatus || 'Pending');
    obj.serialNumber = registrations.length + 1;
    registrations.push(obj);
  });

  return registrations;
}


/* =====================================================================
   VERIFY PAYMENT
===================================================================== */

function handleVerify(id) {
  if (!id) {
    throw new Error('Missing registration id.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const sheet = getSheet();
    const data = sheet.getDataRange().getValues();

    if (data.length < 2) {
      throw new Error('Registration not found: ' + id);
    }

    const headers = data[0].map(normalizeHeader);
    const idCol = findCol(headers, HEADER_ALIASES.id);
    const paidCol = findCol(headers, HEADER_ALIASES.paid);
    const statusCol = findCol(headers, HEADER_ALIASES.paymentStatus);
    const verifiedCol = findCol(headers, HEADER_ALIASES.verifiedAt);

    if (idCol === -1 || paidCol === -1 || statusCol === -1 || verifiedCol === -1) {
      throw new Error('Required registration columns are missing.');
    }

    for (let i = 1; i < data.length; i++) {
      if (String(data[i][idCol]) === String(id)) {
        sheet.getRange(i + 1, paidCol + 1).setValue(true);
        sheet.getRange(i + 1, statusCol + 1).setValue('Paid');
        sheet.getRange(i + 1, verifiedCol + 1).setValue(new Date().toISOString());
        return { id: id };
      }
    }

    throw new Error('Registration not found: ' + id);
  } finally {
    lock.releaseLock();
  }
}


function handleUnverify(id) {
  if (!id) {
    throw new Error('Missing registration id.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const sheet = getSheet();
    const data = sheet.getDataRange().getValues();

    if (data.length < 2) {
      throw new Error('Registration not found: ' + id);
    }

    const headers = data[0].map(normalizeHeader);
    const idCol = findCol(headers, HEADER_ALIASES.id);
    const paidCol = findCol(headers, HEADER_ALIASES.paid);
    const statusCol = findCol(headers, HEADER_ALIASES.paymentStatus);
    const verifiedCol = findCol(headers, HEADER_ALIASES.verifiedAt);

    if (idCol === -1 || paidCol === -1 || statusCol === -1 || verifiedCol === -1) {
      throw new Error('Required registration columns are missing.');
    }

    for (let i = 1; i < data.length; i++) {
      if (String(data[i][idCol]) === String(id)) {
        sheet.getRange(i + 1, paidCol + 1).setValue(false);
        sheet.getRange(i + 1, statusCol + 1).setValue('Pending');
        sheet.getRange(i + 1, verifiedCol + 1).setValue('');
        return { id: id };
      }
    }

    throw new Error('Registration not found: ' + id);
  } finally {
    lock.releaseLock();
  }
}


/* =====================================================================
   ONE-TIME CLEANUP HELPER
===================================================================== */

function fixExistingSheet() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) return;

  const regs = listRegistrations();
  sheet.clearContents();
  sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  sheet.setFrozenRows(1);

  if (regs.length === 0) return;

  const rows = regs.map(function(r) {
    return HEADERS.map(function(h) {
      return r[h] !== undefined && r[h] !== null ? r[h] : '';
    });
  });

  sheet.getRange(2, 1, rows.length, HEADERS.length).setValues(rows);
}


/* =====================================================================
   LIVE AUCTION API (COINS-BASED)
===================================================================== */

function getDefaultAuctionState() {
  return {
    teams: [],
    currentPlayer: null,
    basePrice: 100,
    currentBid: 0,
    highestBidderId: '',
    highestBidderName: '',
    status: 'IDLE', // IDLE | LIVE | SOLD | UNSOLD
    bidHistory: [],
    results: {}, // playerId -> { status, teamId, teamName, soldCoins, updatedAt }
    updatedAt: new Date().toISOString()
  };
}

function readAuctionState() {
  const raw = PropertiesService.getScriptProperties().getProperty(AUCTION_STATE_KEY);
  if (!raw) return getDefaultAuctionState();
  try {
    return Object.assign(getDefaultAuctionState(), JSON.parse(raw));
  } catch (e) {
    return getDefaultAuctionState();
  }
}

function writeAuctionState(state) {
  state.updatedAt = new Date().toISOString();
  PropertiesService.getScriptProperties().setProperty(AUCTION_STATE_KEY, JSON.stringify(state));
  return state;
}

function handleAuctionGet() {
  return { state: readAuctionState() };
}

function handleAuctionPlayers() {
  const regs = listRegistrations();
  const players = regs.map(function(r) {
    return {
      id: r.id,
      firstName: r.firstName || '',
      lastName: r.lastName || '',
      age: r.age || '',
      jersey: r.jersey || '',
      phone: normalizePhone(r.phone),
      email: r.email || '',
      role: r.role || '',
      city: r.city || '',
      playerPhotoUrl: r.playerPhotoUrl || '',
      paid: Boolean(r.paid)
    };
  });
  return { players: players };
}

function handleAuctionSaveTeams(teams) {
  if (!Array.isArray(teams)) {
    throw new Error('Invalid teams list.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const state = readAuctionState();
    state.teams = teams.map(function(t, idx) {
      return {
        id: String(t.id || ('TEAM-' + (idx + 1))),
        name: String(t.name || ('Team ' + (idx + 1))).trim(),
        purseCoins: Number(t.purseCoins) || 0,
        color: String(t.color || '#E8B83A'),
        logoUrl: String(t.logoUrl || '').trim()
      };
    });
    return { state: writeAuctionState(state) };
  } finally {
    lock.releaseLock();
  }
}

function handleAuctionUpdateState(nextState) {
  if (!nextState || typeof nextState !== 'object') {
    throw new Error('Invalid auction state.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const state = readAuctionState();
    const merged = Object.assign({}, state, nextState);
    return { state: writeAuctionState(merged) };
  } finally {
    lock.releaseLock();
  }
}

function getAuctionResultsSheet() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sheet = ss.getSheetByName(AUCTION_RESULTS_SHEET);
  const cols = ['playerId', 'playerName', 'role', 'jersey', 'status', 'teamId', 'teamName', 'soldCoins', 'updatedAt'];
  if (!sheet) {
    sheet = ss.insertSheet(AUCTION_RESULTS_SHEET);
    sheet.getRange(1, 1, 1, cols.length).setValues([cols]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function handleAuctionFinalize(record) {
  if (!record || !record.playerId) {
    throw new Error('Missing player record.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const state = readAuctionState();
    const now = new Date().toISOString();

    state.results = state.results || {};
    state.results[record.playerId] = {
      playerId: record.playerId,
      playerName: record.playerName || '',
      role: record.role || '',
      jersey: record.jersey || '',
      city: record.city || '',
      playerPhotoUrl: record.playerPhotoUrl || '',
      status: record.status, // SOLD | UNSOLD
      teamId: record.teamId || '',
      teamName: record.teamName || '',
      soldCoins: Number(record.soldCoins) || 0,
      updatedAt: now
    };

    state.status = record.status;
    writeAuctionState(state);

    // Also persist to AuctionResults sheet tab
    const sheet = getAuctionResultsSheet();
    const data = sheet.getDataRange().getValues();
    const rowValues = [
      record.playerId,
      record.playerName || '',
      record.role || '',
      record.jersey || '',
      record.status,
      record.teamId || '',
      record.teamName || '',
      Number(record.soldCoins) || 0,
      now
    ];

    let updated = false;
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]) === String(record.playerId)) {
        sheet.getRange(i + 1, 1, 1, rowValues.length).setValues([rowValues]);
        updated = true;
        break;
      }
    }
    if (!updated) {
      sheet.getRange(sheet.getLastRow() + 1, 1, 1, rowValues.length).setValues([rowValues]);
    }

    return { state: state };
  } finally {
    lock.releaseLock();
  }
}

function handleAuctionReset() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const state = readAuctionState();
    state.currentPlayer = null;
    state.currentBid = 0;
    state.highestBidderId = '';
    state.highestBidderName = '';
    state.status = 'IDLE';
    state.bidHistory = [];
    return { state: writeAuctionState(state) };
  } finally {
    lock.releaseLock();
  }
}

function handleAuctionClearAll() {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const state = readAuctionState();
    state.currentPlayer = null;
    state.currentBid = 0;
    state.highestBidderId = '';
    state.highestBidderName = '';
    state.status = 'IDLE';
    state.bidHistory = [];
    state.results = {};
    writeAuctionState(state);

    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const sheet = ss.getSheetByName(AUCTION_RESULTS_SHEET);
    if (sheet && sheet.getLastRow() > 1) {
      sheet.deleteRows(2, sheet.getLastRow() - 1);
    }

    return { state: state };
  } finally {
    lock.releaseLock();
  }
}


/* =====================================================================
   CRICBUZZ-STYLE LIVE SCORE, SCHEDULE, PLAYING XI & ARCHIVE
===================================================================== */

function readJsonProp(key, fallback) {
  const raw = PropertiesService.getScriptProperties().getProperty(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

function writeJsonProp(key, value) {
  PropertiesService.getScriptProperties().setProperty(key, JSON.stringify(value));
  return value;
}

function getMatchHistorySheet() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sheet = ss.getSheetByName(MATCH_HISTORY_SHEET);
  const cols = [
    'matchId', 'title', 'date', 'venue', 'overs',
    'teamAId', 'teamAName', 'teamAScore', 'teamAOvers',
    'teamBId', 'teamBName', 'teamBScore', 'teamBOvers',
    'tossWinner', 'tossDecision', 'winnerId', 'winnerName',
    'resultText', 'manOfTheMatch', 'matchJson', 'completedAt'
  ];
  if (!sheet) {
    sheet = ss.insertSheet(MATCH_HISTORY_SHEET);
    sheet.getRange(1, 1, 1, cols.length).setValues([cols]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function listMatchHistory() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = ss.getSheetByName(MATCH_HISTORY_SHEET);
  if (!sheet) return [];
  const data = sheet.getDataRange().getValues();
  if (data.length < 2) return [];

  const history = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (!row[0]) continue;
    let parsed = null;
    try {
      parsed = row[19] ? JSON.parse(row[19]) : null;
    } catch (e) {
      parsed = null;
    }
    history.push({
      matchId: row[0],
      title: row[1],
      date: row[2],
      venue: row[3],
      overs: row[4],
      teamAId: row[5],
      teamAName: row[6],
      teamAScore: row[7],
      teamAOvers: row[8],
      teamBId: row[9],
      teamBName: row[10],
      teamBScore: row[11],
      teamBOvers: row[12],
      tossWinner: row[13],
      tossDecision: row[14],
      winnerId: row[15],
      winnerName: row[16],
      resultText: row[17],
      manOfTheMatch: row[18],
      fullMatch: parsed,
      completedAt: row[20]
    });
  }
  return history;
}

function handleLiveGet() {
  const auction = readAuctionState();
  const liveMatch = readJsonProp(LIVE_STATE_KEY, null);
  const schedule = readJsonProp(SCHEDULE_STATE_KEY, []);
  const history = listMatchHistory();

  return {
    liveMatch: liveMatch,
    schedule: schedule,
    history: history,
    teams: auction.teams || [],
    auctionResults: auction.results || {}
  };
}

function handleLiveSaveSchedule(schedule) {
  if (!Array.isArray(schedule)) {
    throw new Error('Invalid schedule list.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    writeJsonProp(SCHEDULE_STATE_KEY, schedule);
    return { schedule: schedule };
  } finally {
    lock.releaseLock();
  }
}

function handleLiveUpdateMatch(match) {
  if (!match || typeof match !== 'object') {
    throw new Error('Invalid match object.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    match.updatedAt = new Date().toISOString();
    writeJsonProp(LIVE_STATE_KEY, match);

    // Sync schedule status if scheduled match exists
    const schedule = readJsonProp(SCHEDULE_STATE_KEY, []);
    let changed = false;
    for (let i = 0; i < schedule.length; i++) {
      if (schedule[i].id === match.id) {
        schedule[i].status = match.status || 'LIVE';
        changed = true;
      }
    }
    if (changed) {
      writeJsonProp(SCHEDULE_STATE_KEY, schedule);
    }

    return { liveMatch: match, schedule: schedule };
  } finally {
    lock.releaseLock();
  }
}

function handleLiveFinishMatch(match) {
  if (!match || !match.id) {
    throw new Error('Missing match data.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const now = new Date().toISOString();
    match.status = 'COMPLETED';
    match.updatedAt = now;
    match.completedAt = now;

    writeJsonProp(LIVE_STATE_KEY, match);

    const schedule = readJsonProp(SCHEDULE_STATE_KEY, []);
    for (let i = 0; i < schedule.length; i++) {
      if (schedule[i].id === match.id) {
        schedule[i].status = 'COMPLETED';
        schedule[i].resultText = match.resultText || '';
      }
    }
    writeJsonProp(SCHEDULE_STATE_KEY, schedule);

    const sheet = getMatchHistorySheet();
    const inn1 = match.innings1 || {};
    const inn2 = match.innings2 || {};
    const score1 = (inn1.runs || 0) + '/' + (inn1.wickets || 0);
    const overs1 = Math.floor((inn1.balls || 0) / 6) + '.' + ((inn1.balls || 0) % 6);
    const score2 = (inn2.runs || 0) + '/' + (inn2.wickets || 0);
    const overs2 = Math.floor((inn2.balls || 0) / 6) + '.' + ((inn2.balls || 0) % 6);

    const rowValues = [
      match.id,
      match.title || '',
      match.date || '',
      match.venue || '',
      match.overs || 10,
      match.teamAId || '',
      match.teamAName || '',
      inn1.battingTeamId === match.teamAId ? score1 : score2,
      inn1.battingTeamId === match.teamAId ? overs1 : overs2,
      match.teamBId || '',
      match.teamBName || '',
      inn1.battingTeamId === match.teamBId ? score1 : score2,
      inn1.battingTeamId === match.teamBId ? overs1 : overs2,
      match.tossWinnerName || '',
      match.tossDecision || '',
      match.winnerId || '',
      match.winnerName || '',
      match.resultText || '',
      match.manOfTheMatch || '',
      JSON.stringify(match),
      now
    ];

    const data = sheet.getDataRange().getValues();
    let updated = false;
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]) === String(match.id)) {
        sheet.getRange(i + 1, 1, 1, rowValues.length).setValues([rowValues]);
        updated = true;
        break;
      }
    }
    if (!updated) {
      sheet.getRange(sheet.getLastRow() + 1, 1, 1, rowValues.length).setValues([rowValues]);
    }

    return { liveMatch: match, schedule: schedule, history: listMatchHistory() };
  } finally {
    lock.releaseLock();
  }
}


/* =====================================================================
   JSON RESPONSE
===================================================================== */

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
