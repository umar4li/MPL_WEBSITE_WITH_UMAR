/* =====================================================================
   MOKAMO PREMIER LEAGUE - SEASON 2 / 2027
   Frontend logic — Google Apps Script backend
===================================================================== */

const UPI_ID = '9137097296@ybl';
const UPI_PAYEE_NAME = 'Mokamo Premier League';
const FEE = 100;
const REGISTRATION_DEADLINE = new Date('2027-01-21T23:59:59+05:30').getTime();

function isRegistrationClosed() {
  return Date.now() > REGISTRATION_DEADLINE;
}

/* =====================================================================
   EMAILJS
===================================================================== */
const EMAILJS_PUBLIC_KEY  = 'HAAG1uFdaMt33DEPj';
const EMAILJS_SERVICE_ID  = 'service_tz3yoya';
const EMAILJS_TEMPLATE_ID = 'template_kwpqnfu';
const ADMIN_EMAIL         = 'aliedit1821@gmail.com';

function emailNotificationsReady() {
  return EMAILJS_PUBLIC_KEY &&
    !EMAILJS_PUBLIC_KEY.startsWith('YOUR_') &&
    EMAILJS_SERVICE_ID &&
    !EMAILJS_SERVICE_ID.startsWith('YOUR_') &&
    EMAILJS_TEMPLATE_ID &&
    !EMAILJS_TEMPLATE_ID.startsWith('YOUR_') &&
    window.emailjs;
}

if (emailNotificationsReady()) {
  emailjs.init(EMAILJS_PUBLIC_KEY);
}

function notifyAdminByEmail(entry, result) {
  if (!emailNotificationsReady()) return;

  const params = {
    to_email: ADMIN_EMAIL,
    registration_id: (result && result.id) || entry.id,
    player_name: (entry.firstName + ' ' + entry.lastName).trim(),
    age: entry.age,
    jersey: entry.jersey,
    phone: entry.phone,
    email: entry.email || 'Not provided',
    role: entry.role,
    tshirt: entry.tshirt,
    city: entry.city,
    amount: entry.amount,
    payment_ref: entry.paymentRef || 'Not provided',
    player_photo_url: (result && result.playerPhotoUrl) || 'Not provided',
    screenshot_url: (result && result.screenshotUrl) || 'Not provided',
    registered_at: entry.registeredAt
  };

  emailjs.send(EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, params)
    .then(() => console.log('Admin notified by email for', params.registration_id))
    .catch((err) => console.error('Email notification failed:', err));
}

/* =====================================================================
   GOOGLE APPS SCRIPT API
===================================================================== */
const API_URL =
  'https://script.google.com/macros/s/AKfycbxhXLRdU-0Ft9-KJBUkxBREQxNLPHxK8tKj6Y-wmL6mdMFRDkaGrGTmn-GzY2PeH003/exec';

let allRegs = [];
let currentAdminPin = '';
let adminFilter = 'all';
let submittedPassData = null;
window.registrationSubmitted = false;

const previewUrls = {
  player: null,
  payment: null,
  reviewPlayer: null,
  reviewPayment: null,
  passAvatar: null,
  editPlayer: null
};

function setObjectUrl(key, file) {
  if (previewUrls[key]) {
    URL.revokeObjectURL(previewUrls[key]);
    previewUrls[key] = null;
  }
  if (!file) return '';
  const url = URL.createObjectURL(file);
  previewUrls[key] = url;
  return url;
}

/* =====================================================================
   VIEW ROUTING
===================================================================== */
function showView(view) {
  const registerView = document.getElementById('registerView');
  const playersView = document.getElementById('playersView');
  const statusView = document.getElementById('statusView');
  const adminView = document.getElementById('adminView');

  const navRegister = document.getElementById('navRegister');
  const navPlayers = document.getElementById('navPlayers');
  const navStatus = document.getElementById('navStatus');
  const navAdmin = document.getElementById('navAdmin');
  const mainContainer = document.getElementById('mainContainer');

  registerView?.classList.toggle('hidden', view !== 'register');
  playersView?.classList.toggle('hidden', view !== 'players');
  statusView?.classList.toggle('hidden', view !== 'status');
  adminView?.classList.toggle('hidden', view !== 'admin');

  navRegister?.classList.toggle('active', view === 'register');
  navPlayers?.classList.toggle('active', view === 'players');
  navStatus?.classList.toggle('active', view === 'status');
  navAdmin?.classList.toggle('active', view === 'admin');

  if (view === 'players') {
    mainContainer?.classList.add('wide');
    loadPublicPlayers();
  } else if (view === 'admin') {
    const dashCard = document.getElementById('dashCard');
    const isLoggedIn = dashCard && !dashCard.classList.contains('hidden');
    mainContainer?.classList.toggle('wide', isLoggedIn);
    if (isLoggedIn) loadRegistrations();
  } else {
    mainContainer?.classList.remove('wide');
  }
}

/* =====================================================================
   STEPPER & NAVIGATION
===================================================================== */
function setActiveStep(step) {
  for (let i = 1; i <= 3; i++) {
    const el = document.getElementById('stepItem' + i);
    if (!el) continue;
    el.classList.toggle('active', i === step);
    el.classList.toggle('done', i < step);
  }
}

function getSelectedTshirt() {
  const checked = document.querySelector('input[name="tshirt"]:checked');
  return checked ? checked.value : 'M';
}

function validateDetailsStep() {
  const form = document.getElementById('cricketForm');
  if (!form.checkValidity()) {
    form.reportValidity();
    return false;
  }

  const phoneVal = document.getElementById('phone').value.trim();
  if (!/^\d{10}$/.test(phoneVal)) {
    alert('Please enter a valid 10-digit mobile number.');
    document.getElementById('phone').focus();
    return false;
  }

  if (!document.getElementById('terms').checked) {
    alert('Please agree to the terms and conditions first.');
    return false;
  }

  return true;
}

function goToStep(step) {
  if (window.registrationSubmitted) return;

  if (step === 1) {
    document.getElementById('cricketForm').classList.remove('hidden');
    document.getElementById('paymentView').classList.add('hidden');
    document.getElementById('successCard').classList.add('hidden');
    setActiveStep(1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }

  if (step === 2) {
    if (!validateDetailsStep()) {
      goToStep(1);
      return;
    }
    document.getElementById('cricketForm').classList.add('hidden');
    document.getElementById('paymentView').classList.remove('hidden');
    document.getElementById('successCard').classList.add('hidden');
    setActiveStep(2);
    generateUpiQr();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }

  if (step === 3) {
    if (!validateDetailsStep()) {
      goToStep(1);
      return;
    }

    const paymentRef = document.getElementById('paymentRef').value.trim();
    const screenshot = document.getElementById('paymentScreenshot')?.files[0];

    if (!screenshot) {
      alert('Please upload the payment screenshot (* compulsory).');
      goToStep(2);
      return;
    }

    refreshReview();
    document.getElementById('cricketForm').classList.add('hidden');
    document.getElementById('paymentView').classList.add('hidden');
    document.getElementById('successCard').classList.remove('hidden');
    document.getElementById('reviewPanel').classList.remove('hidden');
    document.getElementById('submittedPanel').classList.add('hidden');
    setActiveStep(3);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

/* =====================================================================
   REVIEW PANEL
===================================================================== */
function refreshReview() {
  const role = document.querySelector('input[name="role"]:checked');

  document.getElementById('reviewName').textContent =
    (document.getElementById('firstName').value.trim().toUpperCase() + ' ' +
     document.getElementById('lastName').value.trim().toUpperCase()).trim() || '-';
  document.getElementById('reviewAge').textContent = document.getElementById('age').value || '-';
  document.getElementById('reviewJersey').textContent = '#' + (document.getElementById('jersey').value || '-');
  document.getElementById('reviewPhone').textContent = document.getElementById('phone').value.trim() || '-';
  document.getElementById('reviewEmail').textContent = document.getElementById('email').value.trim() || '-';
  document.getElementById('reviewRole').textContent = role ? role.value : '-';
  document.getElementById('reviewTshirt').textContent = getSelectedTshirt();
  document.getElementById('reviewCity').textContent = document.getElementById('city').value.trim().toUpperCase() || '-';
  document.getElementById('reviewPaymentRef').textContent = document.getElementById('paymentRef').value.trim().toUpperCase() || '-';
  document.getElementById('reviewPaymentTo').textContent = '₹' + FEE.toFixed(2) + ' → ' + UPI_ID;

  const box = document.getElementById('reviewScreenshotBox');
  if (!box) return;
  box.innerHTML = '';

  const playerPhotoFile = document.getElementById('playerPhoto')?.files[0];
  if (playerPhotoFile) {
    const div = document.createElement('div');
    div.className = 'media-box';
    div.innerHTML = '<b>Player Photo</b>';
    const img = document.createElement('img');
    img.alt = 'Player photo';
    img.src = setObjectUrl('reviewPlayer', playerPhotoFile);
    div.appendChild(img);
    box.appendChild(div);
  } else {
    setObjectUrl('reviewPlayer', null);
  }

  const screenshot = document.getElementById('paymentScreenshot')?.files[0];
  if (screenshot) {
    const div = document.createElement('div');
    div.className = 'media-box';
    div.innerHTML = '<b>Payment Screenshot</b>';
    const img = document.createElement('img');
    img.alt = 'Payment screenshot';
    img.src = setObjectUrl('reviewPayment', screenshot);
    div.appendChild(img);
    box.appendChild(div);
  } else {
    setObjectUrl('reviewPayment', null);
  }
}

/* =====================================================================
   UPI
===================================================================== */
function buildUpiUri() {
  const note = encodeURIComponent('Mokamo Premier League Season 2 Registration 2027');
  const pn = encodeURIComponent(UPI_PAYEE_NAME);
  const pa = encodeURIComponent(UPI_ID);
  return `upi://pay?pa=${pa}&pn=${pn}&am=${FEE.toFixed(2)}&cu=INR&tn=${note}`;
}

function generateUpiQr() {
  const img = document.getElementById('upiQrImg');
  const idText = document.getElementById('upiIdText');
  if (!img || !idText) return;

  const upiUri = buildUpiUri();
  img.src = 'https://api.qrserver.com/v1/create-qr-code/?size=260x260&data=' + encodeURIComponent(upiUri);
  idText.textContent = UPI_ID;
}

async function downloadUpiQr() {
  const upiUri = buildUpiUri();
  const qrUrl = 'https://api.qrserver.com/v1/create-qr-code/?size=500x500&data=' + encodeURIComponent(upiUri);
  try {
    const res = await fetch(qrUrl);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'MPL-Season2-UPI-QR.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (e) {
    window.open(qrUrl, '_blank', 'noopener');
  }
}

function copyUpiId() {
  const msg = document.getElementById('upiCopiedMsg');
  const showCopied = () => {
    if (!msg) return;
    msg.textContent = 'UPI ID copied to clipboard!';
    setTimeout(() => { msg.textContent = ''; }, 1800);
  };

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(UPI_ID)
      .then(showCopied)
      .catch(() => alert('UPI ID: ' + UPI_ID));
  } else {
    alert('UPI ID: ' + UPI_ID);
  }
}

/* =====================================================================
   IMAGE PREVIEWS
===================================================================== */
function previewImageFile(event, boxId, urlKey, altText) {
  const file = event.target.files[0];
  const box = document.getElementById(boxId);
  if (!box) return;
  box.innerHTML = '';

  if (!file) {
    setObjectUrl(urlKey, null);
    box.classList.add('hidden');
    return;
  }

  if (!file.type || !file.type.startsWith('image/')) {
    alert('Please select an image file.');
    event.target.value = '';
    setObjectUrl(urlKey, null);
    box.classList.add('hidden');
    return;
  }

  const img = document.createElement('img');
  img.src = setObjectUrl(urlKey, file);
  img.alt = altText;
  box.appendChild(img);
  box.classList.remove('hidden');
}

function previewPaymentScreenshot(event) {
  previewImageFile(event, 'paymentScreenshotPreview', 'payment', 'Payment screenshot preview');
}

function previewPlayerPhoto(event) {
  previewImageFile(event, 'playerPhotoPreview', 'player', 'Player photo preview');
}

function previewEditPhoto(event) {
  previewImageFile(event, 'editPhotoPreview', 'editPlayer', 'Updated player photo preview');
}

/* =====================================================================
   API CLIENT
===================================================================== */
function apiReady() {
  return API_URL && !API_URL.includes('PASTE_YOUR_GOOGLE_APPS_SCRIPT_WEB_APP_URL_HERE');
}

async function apiRequest(payload) {
  if (!apiReady()) {
    throw new Error('The Google Sheet backend is not connected yet.');
  }

  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  });

  const data = await response.json();
  if (!data.ok) {
    throw new Error(data.error || 'Server request failed.');
  }
  return data;
}

/* =====================================================================
   IMAGE COMPRESSION (MOBILE SAFE)
===================================================================== */
function fileToDataURL(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      resolve('');
      return;
    }

    if (!file.type || !file.type.startsWith('image/')) {
      reject(new Error('Please select a valid image file.'));
      return;
    }

    const reader = new FileReader();

    reader.onload = function () {
      const originalDataURL = reader.result;
      const img = new Image();

      img.onload = function () {
        try {
          const MAX_SIZE = 1000;
          let width = img.naturalWidth;
          let height = img.naturalHeight;

          if (width > MAX_SIZE || height > MAX_SIZE) {
            const scale = Math.min(MAX_SIZE / width, MAX_SIZE / height);
            width = Math.round(width * scale);
            height = Math.round(height * scale);
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;

          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(originalDataURL);
            return;
          }

          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL('image/jpeg', 0.72);
          resolve(!compressed || compressed === 'data:,' ? originalDataURL : compressed);
        } catch (err) {
          resolve(originalDataURL);
        }
      };

      img.onerror = () => resolve(originalDataURL);
      img.src = originalDataURL;
    };

    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onabort = () => reject(new Error('Image reading was cancelled.'));
    reader.readAsDataURL(file);
  });
}

/* =====================================================================
   SUBMIT REGISTRATION
===================================================================== */
async function getFormData() {
  const role = document.querySelector('input[name="role"]:checked');
  const screenshotFile = document.getElementById('paymentScreenshot')?.files[0];
  const playerPhotoFile = document.getElementById('playerPhoto')?.files[0];

  return {
    id: 'REG-' + Date.now(),
    firstName: document.getElementById('firstName').value.trim().toUpperCase(),
    lastName: document.getElementById('lastName').value.trim().toUpperCase(),
    age: document.getElementById('age').value,
    jersey: document.getElementById('jersey').value,
    phone: document.getElementById('phone').value.trim(),
    email: document.getElementById('email').value.trim(),
    role: role ? role.value : '',
    tshirt: getSelectedTshirt(),
    state: document.getElementById('state').value.trim().toUpperCase(),
    city: document.getElementById('city').value.trim().toUpperCase(),
    playerPhoto: await fileToDataURL(playerPhotoFile),
    playerPhotoName: playerPhotoFile ? playerPhotoFile.name : '',
    paymentRef: document.getElementById('paymentRef').value.trim().toUpperCase(),
    paymentScreenshot: await fileToDataURL(screenshotFile),
    paymentScreenshotName: screenshotFile ? screenshotFile.name : '',
    amount: FEE,
    paid: false,
    paymentStatus: 'Pending',
    registeredAt: new Date().toISOString()
  };
}

async function submitRegistration() {
  if (window.registrationSubmitted) return;

  const paymentRef = document.getElementById('paymentRef').value.trim();
  const screenshot = document.getElementById('paymentScreenshot')?.files[0];

  if (!screenshot) {
    alert('Please upload the payment screenshot (* compulsory).');
    goToStep(2);
    return;
  }

  const button = document.getElementById('finalSubmitBtn');
  if (button) {
    button.disabled = true;
    button.textContent = 'Submitting...';
  }

  try {
    const entry = await getFormData();
    const result = await apiRequest({ action: 'submit', registration: entry });

    notifyAdminByEmail(entry, result);
    window.registrationSubmitted = true;

    const regId = result.id || entry.id;
    submittedPassData = {
      id: regId,
      name: (entry.firstName + ' ' + entry.lastName).trim(),
      jersey: entry.jersey,
      role: entry.role,
      tshirt: entry.tshirt,
      city: entry.city,
      photoDataUrl: entry.playerPhoto
    };

    document.getElementById('reviewPanel')?.classList.add('hidden');
    document.getElementById('submittedPanel')?.classList.remove('hidden');

    const successMsg = document.getElementById('successMsg');
    if (successMsg) {
      successMsg.textContent =
        `${entry.firstName}, your registration is submitted! Save your Registration ID: ${regId}.`;
    }

    document.getElementById('passId').textContent = regId;
    document.getElementById('passName').textContent = submittedPassData.name;
    document.getElementById('passJersey').textContent = '#' + entry.jersey;
    document.getElementById('passTshirt').textContent = entry.tshirt;
    document.getElementById('passRole').textContent = entry.role;
    document.getElementById('passCity').textContent = entry.city || '-';

    const playerPhotoFile = document.getElementById('playerPhoto')?.files[0];
    const avatarEl = document.getElementById('passAvatar');
    if (avatarEl && playerPhotoFile) {
      avatarEl.src = setObjectUrl('passAvatar', playerPhotoFile);
    }

    setActiveStep(4);
  } catch (e) {
    console.error(e);
    alert(e.message || 'Registration could not be submitted.');
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = 'Submit Registration';
    }
  }
}

/* =====================================================================
   DOWNLOAD DIGITAL PLAYER PASS (PNG)
===================================================================== */
function downloadPlayerPass() {
  if (!submittedPassData) return;

  const canvas = document.createElement('canvas');
  canvas.width = 840;
  canvas.height = 460;
  const ctx = canvas.getContext('2d');

  // Background
  ctx.fillStyle = '#0d1118';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Border
  ctx.strokeStyle = '#e8b83a';
  ctx.lineWidth = 6;
  ctx.strokeRect(14, 14, canvas.width - 28, canvas.height - 28);

  // Header bar
  ctx.fillStyle = '#18140b';
  ctx.fillRect(17, 17, canvas.width - 34, 86);

  ctx.fillStyle = '#e8b83a';
  ctx.font = 'bold 30px Oswald, sans-serif';
  ctx.fillText('MOKAMO PREMIER LEAGUE · SEASON 2 (2027)', 42, 66);

  ctx.fillStyle = '#9aa3b2';
  ctx.font = 'bold 18px Inter, sans-serif';
  ctx.fillText('ID: ' + submittedPassData.id, 42, 92);

  // Details
  ctx.fillStyle = '#f8f5ec';
  ctx.font = 'bold 40px Oswald, sans-serif';
  ctx.fillText(submittedPassData.name.toUpperCase(), 260, 175);

  ctx.fillStyle = '#e8b83a';
  ctx.font = 'bold 26px Oswald, sans-serif';
  ctx.fillText('JERSEY #' + submittedPassData.jersey + '   |   ' + submittedPassData.role.toUpperCase(), 260, 222);

  ctx.fillStyle = '#9aa3b2';
  ctx.font = '22px Inter, sans-serif';
  ctx.fillText('T-Shirt Size: ' + submittedPassData.tshirt, 260, 276);
  ctx.fillText('Mohalla: ' + (submittedPassData.city || '-'), 260, 314);
  ctx.fillText('Entry Fee: ₹100 (Submitted)', 260, 352);

  ctx.fillStyle = '#b68a1c';
  ctx.font = 'bold 16px Inter, sans-serif';
  ctx.fillText('Official Digital Player Pass · credit@umar-risalat', 42, 418);

  const finishDownload = () => {
    const link = document.createElement('a');
    link.download = `MPL-Pass-${submittedPassData.id}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  if (submittedPassData.photoDataUrl) {
    const img = new Image();
    img.onload = () => {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(42, 134, 185, 225, 14);
      ctx.clip();
      ctx.drawImage(img, 42, 134, 185, 225);
      ctx.restore();
      ctx.strokeStyle = '#e8b83a';
      ctx.lineWidth = 3;
      ctx.strokeRect(42, 134, 185, 225);
      finishDownload();
    };
    img.onerror = finishDownload;
    img.src = submittedPassData.photoDataUrl;
  } else {
    finishDownload();
  }
}

/* =====================================================================
   PUBLIC STATUS CHECK
===================================================================== */
let lastStatusResult = null;

function driveImgUrl(url) {
  if (!url) return '';
  const m = String(url).match(/\/d\/([a-zA-Z0-9_-]+)/) || String(url).match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (m && m[1]) {
    return `https://drive.google.com/thumbnail?id=${m[1]}&sz=w600`;
  }
  return url;
}

async function checkPlayerStatus() {
  const input = document.getElementById('statusQuery');
  const btn = document.getElementById('statusBtn');
  const resultBox = document.getElementById('statusResult');
  if (!input || !resultBox) return;

  const query = input.value.trim();
  if (!query) return;

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Checking...';
  }

  try {
    const data = await apiRequest({ action: 'status', query: query });
    const r = data.registration;
    lastStatusResult = r;
    const badgeClass = r.paid ? 'paid' : 'pending';
    const statusText = r.paid ? 'Verified & Paid (₹100)' : 'Pending Organizer Verification';

    let auctionHtml = '';
    if (r.auction) {
      const a = r.auction;
      const aBadge = a.status === 'SOLD' ? 'paid' : 'pending';
      const aText = a.status === 'SOLD'
        ? `SOLD to ${a.teamName} (${a.soldCoins} Coins)`
        : 'UNSOLD';

      auctionHtml = `
        <div class="review-grid" style="margin-top:12px;">
          <div class="review-cell"><b>Auction Result</b><span class="badge ${aBadge}">${escapeHtml(aText)}</span></div>
          <div class="review-cell"><b>Result Card</b><span><button type="button" class="mini-btn" onclick="downloadStatusAuctionCard()">Download Card (PNG)</button></span></div>
        </div>
      `;
    }

    resultBox.innerHTML = `
      <div class="review-grid">
        <div class="review-cell"><b>Registration ID</b><span>${escapeHtml(r.id)}</span></div>
        <div class="review-cell"><b>Payment Status</b><span class="badge ${badgeClass}">${escapeHtml(statusText)}</span></div>
        <div class="review-cell"><b>Player Name</b><span>${escapeHtml((r.firstName + ' ' + r.lastName).trim())}</span></div>
        <div class="review-cell"><b>Jersey & Role</b><span>#${escapeHtml(r.jersey)} · ${escapeHtml(r.role)}</span></div>
      </div>
      ${auctionHtml}
      <div style="margin-top:14px;display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <button type="button" class="btn-primary" onclick="downloadStatusPlayerPass()">Download Player Pass (PNG)</button>
        <button type="button" class="btn-secondary" onclick="openEditRegistration()">Edit My Details / Photo</button>
      </div>
    `;
    resultBox.classList.remove('hidden');
    document.getElementById('editRegPanel')?.classList.add('hidden');
  } catch (e) {
    lastStatusResult = null;
    resultBox.innerHTML = `<div class="info-box" style="border-color:rgba(239,68,68,0.45);color:#fca5a5;">${escapeHtml(e.message)}</div>`;
    resultBox.classList.remove('hidden');
    document.getElementById('editRegPanel')?.classList.add('hidden');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Check';
    }
  }
}

function openEditRegistration() {
  const r = lastStatusResult;
  if (!r) return;

  document.getElementById('editFirstName').value = r.firstName || '';
  document.getElementById('editLastName').value = r.lastName || '';
  document.getElementById('editAge').value = r.age || '';
  document.getElementById('editJersey').value = r.jersey || '';
  document.getElementById('editRole').value = r.role || 'Batsman';
  document.getElementById('editTshirt').value = r.tshirt || 'M';
  document.getElementById('editCity').value = r.city || '';
  document.getElementById('editState').value = r.state || 'Jharkhand';
  document.getElementById('editEmail').value = r.email || '';

  const photoInput = document.getElementById('editPlayerPhoto');
  if (photoInput) photoInput.value = '';
  const photoPreview = document.getElementById('editPhotoPreview');
  if (photoPreview) {
    photoPreview.innerHTML = '';
    photoPreview.classList.add('hidden');
  }

  document.getElementById('editRegPanel')?.classList.remove('hidden');
}

function cancelEditRegistration() {
  document.getElementById('editRegPanel')?.classList.add('hidden');
}

async function saveEditedRegistration() {
  const r = lastStatusResult;
  if (!r) return;

  const btn = document.getElementById('saveEditBtn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Saving...';
  }

  try {
    const photoFile = document.getElementById('editPlayerPhoto')?.files[0];
    const payload = {
      id: r.id,
      phone: r.phone,
      firstName: document.getElementById('editFirstName').value.trim().toUpperCase(),
      lastName: document.getElementById('editLastName').value.trim().toUpperCase(),
      age: document.getElementById('editAge').value,
      jersey: document.getElementById('editJersey').value,
      role: document.getElementById('editRole').value,
      tshirt: document.getElementById('editTshirt').value,
      city: document.getElementById('editCity').value.trim().toUpperCase(),
      state: document.getElementById('editState').value.trim().toUpperCase(),
      email: document.getElementById('editEmail').value.trim(),
      playerPhoto: photoFile ? await fileToDataURL(photoFile) : '',
      playerPhotoName: photoFile ? photoFile.name : ''
    };

    await apiRequest({ action: 'update_registration', registration: payload });
    alert('Registration details updated successfully!');
    document.getElementById('editRegPanel')?.classList.add('hidden');
    await checkPlayerStatus();
  } catch (e) {
    alert(e.message || 'Could not update registration.');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Save Changes';
    }
  }
}

async function downloadStatusPlayerPass() {
  const r = lastStatusResult;
  if (!r) return;

  let photoDataUrl = '';
  if (r.playerPhotoUrl) {
    try {
      const imgRes = await apiRequest({ action: 'image_base64', url: r.playerPhotoUrl });
      photoDataUrl = imgRes.dataUrl || '';
    } catch (e) {
      photoDataUrl = '';
    }
  }

  submittedPassData = {
    id: r.id,
    name: ((r.firstName || '') + ' ' + (r.lastName || '')).trim(),
    jersey: r.jersey || '-',
    role: r.role || 'Player',
    tshirt: r.tshirt || 'M',
    city: r.city || '-',
    photoDataUrl: photoDataUrl
  };
  downloadPlayerPass();
}

async function downloadStatusAuctionCard() {
  const r = lastStatusResult;
  if (!r || !r.auction) return;

  const fullName = ((r.firstName || '') + ' ' + (r.lastName || '')).trim() || 'Player';
  const a = r.auction;
  const st = a.status === 'SOLD' ? 'SOLD' : 'UNSOLD';

  const canvas = document.createElement('canvas');
  canvas.width = 880;
  canvas.height = 480;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#0b0e14';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#e8b83a';
  ctx.lineWidth = 6;
  ctx.strokeRect(14, 14, canvas.width - 28, canvas.height - 28);

  ctx.fillStyle = '#151a24';
  ctx.fillRect(17, 17, canvas.width - 34, 84);

  ctx.fillStyle = '#e8b83a';
  ctx.font = 'bold 28px Oswald, sans-serif';
  ctx.fillText('MOKAMO PREMIER LEAGUE · SEASON 2 (2027)', 42, 62);

  ctx.fillStyle = '#9aa3b2';
  ctx.font = 'bold 16px Inter, sans-serif';
  ctx.fillText('OFFICIAL LIVE AUCTION RESULT', 42, 88);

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

  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8f5ec';
  ctx.font = 'bold 42px Oswald, sans-serif';
  ctx.fillText(fullName.toUpperCase(), 265, 192);

  ctx.fillStyle = '#e8b83a';
  ctx.font = 'bold 22px Oswald, sans-serif';
  ctx.fillText(
    `${(r.role || 'PLAYER').toUpperCase()}  |  JERSEY #${r.jersey || '-'}  |  ${(r.city || '-').toUpperCase()}`,
    265,
    232
  );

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
    ctx.fillText((a.teamName || '-').toUpperCase(), 290, 345);

    ctx.fillStyle = '#e8b83a';
    ctx.fillText((a.soldCoins || 0) + ' COINS', 610, 345);
  } else {
    ctx.fillStyle = '#fca5a5';
    ctx.font = 'bold 30px Oswald, sans-serif';
    ctx.fillText('PLAYER WENT UNSOLD IN THIS ROUND', 290, 332);
  }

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
      drawFallbackAvatar();
      const link = document.createElement('a');
      link.download = `MPL-${st}-${fullName.replace(/\s+/g, '-')}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    }
  };

  let imgSrc = '';
  if (r.playerPhotoUrl) {
    try {
      const imgRes = await apiRequest({ action: 'image_base64', url: r.playerPhotoUrl });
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

/* =====================================================================
   ADMIN DASHBOARD
===================================================================== */
async function checkPin() {
  const input = document.getElementById('adminPin');
  const loginCard = document.getElementById('loginCard');
  const dashCard = document.getElementById('dashCard');
  const mainContainer = document.getElementById('mainContainer');
  const btn = document.getElementById('adminLoginBtn');

  if (!input || !loginCard || !dashCard) return;
  const val = input.value.trim();
  if (!val) return;

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Verifying...';
  }

  try {
    const data = await apiRequest({ action: 'list', pin: val });
    allRegs = data.registrations || [];
    currentAdminPin = val;

    loginCard.classList.add('hidden');
    dashCard.classList.remove('hidden');
    mainContainer?.classList.add('wide');

    renderStats();
    renderTable();
  } catch (e) {
    alert(e.message || 'Wrong PIN or server error.');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Unlock Dashboard';
    }
  }
}

async function loadRegistrations() {
  if (!currentAdminPin) return;
  try {
    const data = await apiRequest({ action: 'list', pin: currentAdminPin });
    allRegs = data.registrations || [];
    renderStats();
    renderTable();
  } catch (e) {
    console.error(e);
    alert(e.message || 'Could not load registrations.');
  }
}

function setAdminFilter(filter) {
  adminFilter = filter;
  document.getElementById('filterAll')?.classList.toggle('active', filter === 'all');
  document.getElementById('filterPaid')?.classList.toggle('active', filter === 'paid');
  document.getElementById('filterPending')?.classList.toggle('active', filter === 'pending');
  renderTable();
}

function renderStats() {
  const total = allRegs.length;
  const paid = allRegs.filter(r => r.paid === true).length;
  const pending = total - paid;
  const revenue = allRegs
    .filter(r => r.paid === true)
    .reduce((sum, r) => sum + (parseFloat(r.amount) || 0), 0);

  document.getElementById('statTotal').textContent = total;
  document.getElementById('statPaid').textContent = paid;
  document.getElementById('statPending').textContent = pending;
  document.getElementById('statRevenue').textContent = '₹' + revenue.toFixed(2);

  const roles = ['Batsman', 'Bowler', 'All-rounder', 'Hitter', 'Wicketkeeper'];
  const roleBox = document.getElementById('roleStats');
  if (roleBox) {
    roleBox.innerHTML = roles.map(role => {
      const count = allRegs.filter(r => String(r.role || '').toLowerCase() === role.toLowerCase()).length;
      return `<div class="role-stat-pill">${escapeHtml(role)}: <strong>${count}</strong></div>`;
    }).join('');
  }
}

function formatDate(isoStr) {
  if (!isoStr) return '-';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) +
    ' ' + d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

function renderTable() {
  const body = document.getElementById('regBody');
  const searchBox = document.getElementById('searchBox');
  if (!body) return;

  const search = searchBox ? searchBox.value.trim().toLowerCase() : '';
  body.innerHTML = '';

  const filtered = allRegs
    .slice()
    .reverse()
    .filter(r => {
      if (adminFilter === 'paid' && !r.paid) return false;
      if (adminFilter === 'pending' && r.paid) return false;
      if (!search) return true;

      const name = ((r.firstName || '') + ' ' + (r.lastName || '')).toLowerCase();
      return name.includes(search) ||
        String(r.phone || '').toLowerCase().includes(search) ||
        String(r.paymentRef || '').toLowerCase().includes(search) ||
        String(r.id || '').toLowerCase().includes(search);
    });

  if (filtered.length === 0) {
    body.innerHTML = '<tr><td colspan="16" style="text-align:center;color:var(--muted);padding:20px;">No registrations found.</td></tr>';
    return;
  }

  filtered.forEach(r => {
    const tr = document.createElement('tr');
    const paymentHtml = r.paid
      ? `<span class="badge paid">Paid ₹${escapeHtml(r.amount)}</span>`
      : '<span class="badge pending">Pending</span>';

    const actionHtml = (r.paid
      ? `<button class="mini-btn" style="background:var(--danger-soft);color:#fca5a5;border:1px solid rgba(239,68,68,0.4);" onclick="unmarkPaid('${escapeHtml(r.id)}')">Undo</button>`
      : `<button class="mini-btn" onclick="markPaid('${escapeHtml(r.id)}')">Approve</button>`) +
      ` <button class="mini-btn" style="background:transparent;color:#fca5a5;border:1px solid rgba(239,68,68,0.35);margin-left:4px;" onclick="deleteReg('${escapeHtml(r.id)}')">Delete</button>`;

    const screenshotHtml = r.screenshotUrl
      ? `<a class="mini-btn" href="${escapeHtml(r.screenshotUrl)}" target="_blank" rel="noopener">View</a>`
      : '-';

    const playerPhotoHtml = r.playerPhotoUrl
      ? `<a class="mini-btn" href="${escapeHtml(r.playerPhotoUrl)}" target="_blank" rel="noopener">Photo</a>`
      : '-';

    tr.innerHTML = `
      <td>${escapeHtml(r.serialNumber || '-')}</td>
      <td>${escapeHtml(r.firstName || '-')}</td>
      <td>${escapeHtml(r.lastName || '-')}</td>
      <td>${escapeHtml(r.age || '-')}</td>
      <td>${escapeHtml(r.jersey || '-')}</td>
      <td>${escapeHtml(r.phone || '-')}</td>
      <td>${escapeHtml(r.email || '-')}</td>
      <td>${escapeHtml(r.role || '-')}</td>
      <td>${escapeHtml(r.tshirt || '-')}</td>
      <td>${escapeHtml(r.city || '-')}</td>
      <td>${playerPhotoHtml}</td>
      <td>${escapeHtml(r.paymentRef || '-')}</td>
      <td>${screenshotHtml}</td>
      <td>${paymentHtml}</td>
      <td>${escapeHtml(formatDate(r.registeredAt))}</td>
      <td>${actionHtml}</td>
    `;
    body.appendChild(tr);
  });
}

async function markPaid(id) {
  const entry = allRegs.find(r => r.id === id);
  if (!entry) return;

  if (!confirm(
    `Verify payment reference "${entry.paymentRef || '-'}" for ${(entry.firstName || '')} ${(entry.lastName || '')} before marking PAID?`
  )) {
    return;
  }

  try {
    await apiRequest({ action: 'verify', id: id, pin: currentAdminPin });
    alert('Payment verified successfully.');
    await loadRegistrations();
  } catch (e) {
    alert(e.message || 'Could not verify payment.');
  }
}

async function unmarkPaid(id) {
  const entry = allRegs.find(r => r.id === id);
  if (!entry) return;

  if (!confirm(
    `Undo approval for ${(entry.firstName || '')} ${(entry.lastName || '')} and mark payment as PENDING again?`
  )) {
    return;
  }

  try {
    await apiRequest({ action: 'unverify', id: id, pin: currentAdminPin });
    alert('Approval undone. Status is now Pending.');
    await loadRegistrations();
  } catch (e) {
    alert(e.message || 'Could not undo approval.');
  }
}

async function deleteReg(id) {
  const entry = allRegs.find(r => r.id === id);
  if (!entry) return;

  if (!confirm(
    `PERMANENTLY DELETE registration of ${(entry.firstName || '')} ${(entry.lastName || '')} (${entry.phone || '-'})? This cannot be undone.`
  )) {
    return;
  }

  try {
    await apiRequest({ action: 'delete_registration', id: id, pin: currentAdminPin });
    alert('Registration deleted.');
    await loadRegistrations();
  } catch (e) {
    alert(e.message || 'Could not delete registration.');
  }
}

let publicPlayers = [];

async function loadPublicPlayers() {
  const grid = document.getElementById('publicPlayersGrid');
  const countEl = document.getElementById('publicPlayersCount');
  if (!grid) return;

  try {
    const data = await apiRequest({ action: 'public_players' });
    publicPlayers = data.players || [];
    renderPublicPlayers();
  } catch (e) {
    if (countEl) countEl.textContent = 'Could not load players.';
  }
}

function renderPublicPlayers() {
  const grid = document.getElementById('publicPlayersGrid');
  const countEl = document.getElementById('publicPlayersCount');
  const search = (document.getElementById('publicPlayerSearch')?.value || '').trim().toLowerCase();
  if (!grid) return;

  const list = publicPlayers.filter(p => {
    if (!search) return true;
    const name = ((p.firstName || '') + ' ' + (p.lastName || '')).toLowerCase();
    return name.includes(search) || String(p.city || '').toLowerCase().includes(search) || String(p.role || '').toLowerCase().includes(search);
  });

  if (countEl) countEl.textContent = `${publicPlayers.length} Verified Players`;

  if (list.length === 0) {
    grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:var(--muted);padding:20px;">No verified players found yet.</div>';
    return;
  }

  grid.innerHTML = list.map(p => {
    const fullName = ((p.firstName || '') + ' ' + (p.lastName || '')).trim();
    const imgSrc = driveImgUrl(p.playerPhotoUrl);
    return `
      <div style="background:var(--bg);border:1px solid var(--border);border-radius:12px;padding:12px;display:flex;gap:12px;align-items:center;">
        <img src="${escapeHtml(imgSrc)}" alt="" style="width:52px;height:64px;border-radius:8px;object-fit:cover;border:1px solid var(--border-strong);background:#141821;flex-shrink:0;" onerror="this.style.visibility='hidden'">
        <div style="min-width:0;">
          <div style="font-weight:700;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(fullName)}</div>
          <div style="font-size:11.5px;color:var(--gold-light);">#${escapeHtml(p.jersey || '-')} · ${escapeHtml(p.role || '-')}</div>
          <div style="font-size:11px;color:var(--muted);">${escapeHtml(p.city || '-')}</div>
        </div>
      </div>
    `;
  }).join('');
}

function exportCSV() {
  const headers = [
    'ID', 'First', 'Last', 'Age', 'Jersey', 'Phone', 'Email', 'Role',
    'T-Shirt', 'State', 'Mohalla', 'PlayerPhotoUrl', 'PaymentRef',
    'ScreenshotUrl', 'Amount', 'Paid', 'PaymentStatus', 'RegisteredAt', 'VerifiedAt'
  ];

  const rows = allRegs.map(r => [
    r.id, r.firstName, r.lastName, r.age, r.jersey, r.phone, r.email, r.role,
    r.tshirt, r.state, r.city, r.playerPhotoUrl || '', r.paymentRef,
    r.screenshotUrl, r.amount, r.paid ? 'Yes' : 'No', r.paymentStatus,
    r.registeredAt, r.verifiedAt || ''
  ]);

  const csv = headers.join(',') + '\n' +
    rows.map(row => row.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'mpl-registrations-2027.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}

document.addEventListener('DOMContentLoaded', () => {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  if (isRegistrationClosed()) {
    document.querySelector('.stepper')?.classList.add('hidden');
    document.getElementById('cricketForm')?.classList.add('hidden');
    document.getElementById('paymentView')?.classList.add('hidden');
    document.getElementById('successCard')?.classList.add('hidden');
    document.getElementById('closedView')?.classList.remove('hidden');
  }
  generateUpiQr();
});
