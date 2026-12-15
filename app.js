/* =====================================================================
   MOKAMO PREMIER LEAGUE - SEASON 2 / 2027
   Frontend logic — Google Apps Script backend
===================================================================== */

const UPI_ID = '9661926530@ybl';
const UPI_PAYEE_NAME = 'Mokamo Premier League';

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
  if (!emailNotificationsReady()) {
    console.warn('Email notifications are not configured.');
    return;
  }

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
    .then(() => {
      console.log('Admin notified by email for', params.registration_id);
    })
    .catch((err) => {
      console.error('Email notification failed:', err);
    });
}

/* =====================================================================
   GOOGLE APPS SCRIPT API
===================================================================== */

const API_URL =
  'https://script.google.com/macros/s/AKfycbxhXLRdU-0Ft9-KJBUkxBREQxNLPHxK8tKj6Y-wmL6mdMFRDkaGrGTmn-GzY2PeH003/exec';

const FEE = 99.18;

let allRegs = [];
let currentAdminPin = '';
let adminFilter = 'all';
window.registrationSubmitted = false;

const previewUrls = {
  player: null,
  payment: null,
  reviewPlayer: null,
  reviewPayment: null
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
   VIEW
===================================================================== */

function showView(view) {
  const registerView = document.getElementById('registerView');
  const adminView = document.getElementById('adminView');
  const navRegister = document.getElementById('navRegister');
  const navAdmin = document.getElementById('navAdmin');
  const mainWrap = document.getElementById('mainWrap');

  if (registerView) {
    registerView.classList.toggle('hidden', view !== 'register');
  }
  if (adminView) {
    adminView.classList.toggle('hidden', view !== 'admin');
  }
  if (navRegister) {
    navRegister.classList.toggle('active', view === 'register');
  }
  if (navAdmin) {
    navAdmin.classList.toggle('active', view === 'admin');
  }

  if (view === 'admin') {
    const loginCard = document.getElementById('loginCard');
    const dashCard = document.getElementById('dashCard');
    const isLoggedIn = loginCard && dashCard && !dashCard.classList.contains('hidden');

    if (mainWrap) {
      mainWrap.classList.toggle('admin-wide', isLoggedIn);
    }
    if (isLoggedIn) {
      loadRegistrations();
    }
  } else if (mainWrap) {
    mainWrap.classList.remove('admin-wide');
  }
}

/* =====================================================================
   STEPS
===================================================================== */

function setActiveStep(step) {
  const step1 = document.getElementById('stepDot1');
  const step2 = document.getElementById('stepDot2');
  const step3 = document.getElementById('stepDot3');

  if (step1) step1.classList.toggle('active', step === 1);
  if (step2) step2.classList.toggle('active', step === 2);
  if (step3) step3.classList.toggle('active', step === 3);
}

/* =====================================================================
   REVIEW
===================================================================== */

function refreshReview() {
  const role = document.querySelector('input[name="role"]:checked');

  document.getElementById('reviewName').textContent =
    (document.getElementById('firstName').value.trim() + ' ' +
     document.getElementById('lastName').value.trim()).trim() || '-';
  document.getElementById('reviewAge').textContent =
    document.getElementById('age').value || '-';
  document.getElementById('reviewJersey').textContent =
    document.getElementById('jersey').value || '-';
  document.getElementById('reviewPhone').textContent =
    document.getElementById('phone').value.trim() || '-';
  document.getElementById('reviewEmail').textContent =
    document.getElementById('email').value.trim() || '-';
  document.getElementById('reviewRole').textContent =
    role ? role.value : '-';
  document.getElementById('reviewTshirt').textContent =
    document.getElementById('tshirt').value || '-';
  document.getElementById('reviewCity').textContent =
    document.getElementById('city').value.trim() || '-';
  document.getElementById('reviewPaymentRef').textContent =
    document.getElementById('paymentRef').value.trim() || '-';
  document.getElementById('reviewPaymentTo').textContent =
    '₹' + FEE.toFixed(2) + ' → ' + UPI_ID;

  const box = document.getElementById('reviewScreenshotBox');
  if (!box) return;
  box.innerHTML = '';

  const playerPhotoInput = document.getElementById('playerPhoto');
  const playerPhotoFile = playerPhotoInput && playerPhotoInput.files[0];

  if (playerPhotoFile) {
    const title = document.createElement('div');
    title.textContent = 'Player Photo';
    title.style.cssText =
      'font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px;';
    box.appendChild(title);

    const playerImg = document.createElement('img');
    playerImg.alt = 'Player photo';
    playerImg.src = setObjectUrl('reviewPlayer', playerPhotoFile);
    playerImg.style.cssText =
      'max-width:180px;max-height:220px;object-fit:cover;border-radius:10px;margin-bottom:12px;';
    box.appendChild(playerImg);
  } else {
    setObjectUrl('reviewPlayer', null);
  }

  const screenshotInput = document.getElementById('paymentScreenshot');
  const screenshot = screenshotInput && screenshotInput.files[0];

  if (screenshot) {
    const title = document.createElement('div');
    title.textContent = 'Payment Screenshot';
    title.style.cssText =
      'font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px;';
    box.appendChild(title);

    const img = document.createElement('img');
    img.alt = 'Payment screenshot';
    img.src = setObjectUrl('reviewPayment', screenshot);
    img.style.cssText =
      'max-width:100%;max-height:260px;border-radius:10px;border:1px solid var(--border-strong);';
    box.appendChild(img);
  } else {
    setObjectUrl('reviewPayment', null);
  }

  if (!playerPhotoFile && !screenshot) {
    box.textContent = 'No image selected.';
  }
}

/* =====================================================================
   STEP VALIDATION & NAVIGATION
===================================================================== */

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
    return;
  }

  if (step === 3) {
    if (!validateDetailsStep()) {
      goToStep(1);
      return;
    }

    const paymentRef = document.getElementById('paymentRef').value.trim();
    const screenshotInput = document.getElementById('paymentScreenshot');
    const screenshot = screenshotInput && screenshotInput.files[0];

    if (!paymentRef && !screenshot) {
      alert('Please enter the transaction ID / UTR OR upload the successful payment screenshot.');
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
  }
}

function goToPayment() {
  goToStep(2);
}

function backToDetails() {
  goToStep(1);
}

/* =====================================================================
   UPI
===================================================================== */

function buildUpiUri() {
  const note = encodeURIComponent('Mokamo Premier League Season 2 Registration 2027');
  const pn = encodeURIComponent(UPI_PAYEE_NAME);
  const pa = encodeURIComponent(UPI_ID);

  return (
    'upi://pay?pa=' + pa +
    '&pn=' + pn +
    '&am=' + FEE.toFixed(2) +
    '&cu=INR&tn=' + note
  );
}

function generateUpiQr() {
  const img = document.getElementById('upiQrImg');
  const idText = document.getElementById('upiIdText');
  const deepLink = document.getElementById('upiDeepLink');

  if (!img || !idText) return;

  const upiUri = buildUpiUri();
  const qrApiUrl =
    'https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=' +
    encodeURIComponent(upiUri);

  img.src = qrApiUrl;
  idText.textContent = UPI_ID;
  if (deepLink) {
    deepLink.href = upiUri;
  }
}

function copyUpiId() {
  const msg = document.getElementById('upiCopiedMsg');
  const showCopied = () => {
    if (!msg) return;
    msg.style.visibility = 'visible';
    setTimeout(() => {
      msg.style.visibility = 'hidden';
    }, 1500);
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

function previewImageFile(event, boxId, urlKey, altText, maxHeight) {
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
  if (maxHeight) {
    img.style.maxWidth = '100%';
    img.style.maxHeight = maxHeight;
    img.style.borderRadius = '10px';
  }
  box.appendChild(img);
  box.classList.remove('hidden');
}

function previewPaymentScreenshot(event) {
  previewImageFile(
    event,
    'paymentScreenshotPreview',
    'payment',
    'Payment screenshot preview'
  );
}

function previewPlayerPhoto(event) {
  previewImageFile(
    event,
    'playerPhotoPreview',
    'player',
    'Player photo preview',
    '240px'
  );
}

/* =====================================================================
   API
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

async function getAllRegs(pin) {
  const data = await apiRequest({ action: 'list', pin: pin });
  return data.registrations || [];
}

async function saveRegistration(entry) {
  return await apiRequest({ action: 'submit', registration: entry });
}

async function verifyRegistration(id, pin) {
  return await apiRequest({ action: 'verify', id: id, pin: pin });
}

/* =====================================================================
   FILE TO BASE64 - MOBILE SAFE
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

          let compressedDataURL;
          try {
            compressedDataURL = canvas.toDataURL('image/jpeg', 0.72);
          } catch (error) {
            resolve(originalDataURL);
            return;
          }

          if (!compressedDataURL || compressedDataURL === 'data:,') {
            resolve(originalDataURL);
            return;
          }

          resolve(compressedDataURL);
        } catch (error) {
          resolve(originalDataURL);
        }
      };

      img.onerror = function () {
        resolve(originalDataURL);
      };

      img.src = originalDataURL;
    };

    reader.onerror = function () {
      reject(new Error('Could not read the selected image. Please select it again.'));
    };

    reader.onabort = function () {
      reject(new Error('Image reading was cancelled. Please select it again.'));
    };

    reader.readAsDataURL(file);
  });
}

/* =====================================================================
   GET FORM DATA
===================================================================== */

async function getFormData() {
  const role = document.querySelector('input[name="role"]:checked');
  const screenshotInput = document.getElementById('paymentScreenshot');
  const screenshotFile = screenshotInput && screenshotInput.files[0];
  const playerPhotoInput = document.getElementById('playerPhoto');
  const playerPhotoFile = playerPhotoInput && playerPhotoInput.files[0];

  return {
    id: 'REG-' + Date.now(),
    firstName: document.getElementById('firstName').value.trim(),
    lastName: document.getElementById('lastName').value.trim(),
    age: document.getElementById('age').value,
    jersey: document.getElementById('jersey').value,
    phone: document.getElementById('phone').value.trim(),
    email: document.getElementById('email').value.trim(),
    role: role ? role.value : '',
    tshirt: document.getElementById('tshirt').value,
    state: document.getElementById('state').value.trim(),
    city: document.getElementById('city').value.trim(),
    playerPhoto: await fileToDataURL(playerPhotoFile),
    playerPhotoName: playerPhotoFile ? playerPhotoFile.name : '',
    paymentRef: document.getElementById('paymentRef').value.trim(),
    paymentScreenshot: await fileToDataURL(screenshotFile),
    paymentScreenshotName: screenshotFile ? screenshotFile.name : '',
    amount: FEE,
    paid: false,
    paymentStatus: 'Pending',
    registeredAt: new Date().toISOString()
  };
}

/* =====================================================================
   SUBMIT REGISTRATION
===================================================================== */

async function submitRegistration() {
  if (window.registrationSubmitted) return;

  const paymentRef = document.getElementById('paymentRef').value.trim();
  const screenshotInput = document.getElementById('paymentScreenshot');
  const screenshot = screenshotInput && screenshotInput.files[0];

  if (!paymentRef && !screenshot) {
    alert('Please enter the transaction ID / UTR OR upload the successful payment screenshot.');
    goToStep(2);
    return;
  }

  if (!apiReady()) {
    alert('The registration server is not connected yet. Please check the Apps Script Web App URL.');
    return;
  }

  const button = document.getElementById('finalSubmitBtn');
  if (button) {
    button.disabled = true;
    button.textContent = 'Submitting...';
  }

  try {
    const entry = await getFormData();
    const result = await saveRegistration(entry);

    notifyAdminByEmail(entry, result);
    window.registrationSubmitted = true;

    const reviewPanel = document.getElementById('reviewPanel');
    const submittedPanel = document.getElementById('submittedPanel');

    if (reviewPanel) reviewPanel.classList.add('hidden');
    if (submittedPanel) submittedPanel.classList.remove('hidden');

    const successMsg = document.getElementById('successMsg');
    if (successMsg) {
      successMsg.textContent =
        entry.firstName +
        ', Registration successfully submitted for Mokamo Premier League Season 2 (2027). ' +
        'Your Registration ID is ' + (result.id || entry.id) + '.';
    }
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
   ADMIN LOGIN & DASHBOARD
===================================================================== */

async function checkPin() {
  const input = document.getElementById('adminPin');
  const loginCard = document.getElementById('loginCard');
  const dashCard = document.getElementById('dashCard');
  const mainWrap = document.getElementById('mainWrap');
  const button = document.getElementById('adminLoginBtn');

  if (!input || !loginCard || !dashCard) return;

  const val = input.value.trim();
  if (!val) {
    alert('Enter the admin PIN.');
    return;
  }

  if (!apiReady()) {
    alert('The Google Sheet backend is not connected yet.');
    return;
  }

  if (button) {
    button.disabled = true;
    button.textContent = 'Checking...';
  }

  try {
    allRegs = await getAllRegs(val);
    currentAdminPin = val;

    loginCard.classList.add('hidden');
    dashCard.classList.remove('hidden');
    if (mainWrap) mainWrap.classList.add('admin-wide');

    renderStats();
    renderTable();
  } catch (e) {
    alert(e.message || 'Wrong PIN or server error.');
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = 'Enter dashboard';
    }
  }
}

async function loadRegistrations() {
  if (!apiReady()) return;

  try {
    allRegs = await getAllRegs(currentAdminPin);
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
  const revenue = allRegs
    .filter(r => r.paid === true)
    .reduce((sum, r) => sum + (parseFloat(r.amount) || 0), 0);

  const totalEl = document.getElementById('statTotal');
  const paidEl = document.getElementById('statPaid');
  const revenueEl = document.getElementById('statRevenue');

  if (totalEl) totalEl.textContent = total;
  if (paidEl) paidEl.textContent = paid;
  if (revenueEl) revenueEl.textContent = '₹' + revenue.toFixed(2);
}

function formatDate(isoStr) {
  if (!isoStr) return '-';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) +
    ' ' + d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

function renderTable() {
  const searchBox = document.getElementById('searchBox');
  const body = document.getElementById('regBody');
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
      const phone = String(r.phone || '').toLowerCase();
      const email = String(r.email || '').toLowerCase();
      const paymentRef = String(r.paymentRef || '').toLowerCase();

      return name.includes(search) ||
        phone.includes(search) ||
        email.includes(search) ||
        paymentRef.includes(search);
    });

  if (filtered.length === 0) {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td colspan="16" style="text-align:center;color:var(--muted);padding:18px;">No registrations found.</td>';
    body.appendChild(tr);
    return;
  }

  filtered.forEach(r => {
    const tr = document.createElement('tr');

    const paymentHtml = r.paid
      ? '<span class="tag paid">Paid ₹' + escapeHtml(r.amount) + '</span>'
      : '<span class="tag pending">Pending</span>';

    const actionHtml = r.paid
      ? '<button class="verify-btn" disabled>Verified</button>'
      : '<button class="verify-btn" onclick="markPaid(\'' + escapeHtml(r.id) + '\')">Verify & Mark Paid</button>';

    const screenshotHtml = r.screenshotUrl
      ? '<a class="verify-btn" href="' + escapeHtml(r.screenshotUrl) + '" target="_blank" rel="noopener">View</a>'
      : '-';

    const playerPhotoHtml = r.playerPhotoUrl
      ? '<a class="verify-btn" href="' + escapeHtml(r.playerPhotoUrl) + '" target="_blank" rel="noopener">Photo</a>'
      : '-';

    tr.innerHTML = `
      <td>${escapeHtml(r.serialNumber || '-')}</td>
      <td>${escapeHtml(r.firstName)}</td>
      <td>${escapeHtml(r.lastName)}</td>
      <td>${escapeHtml(r.age)}</td>
      <td>${escapeHtml(r.jersey)}</td>
      <td>${escapeHtml(r.phone)}</td>
      <td>${escapeHtml(r.email || '-')}</td>
      <td>${escapeHtml(r.role)}</td>
      <td>${escapeHtml(r.tshirt)}</td>
      <td>${escapeHtml(r.city)}</td>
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

/* =====================================================================
   MARK PAYMENT PAID
===================================================================== */

async function markPaid(id) {
  const entry = allRegs.find(r => r.id === id);
  if (!entry) {
    alert('Registration not found.');
    return;
  }

  if (!confirm(
    'Verify payment reference "' + (entry.paymentRef || '-') +
    '" for ' + (entry.firstName || '') + ' ' + (entry.lastName || '') +
    ' in your UPI app / bank statement before marking it PAID.'
  )) {
    return;
  }

  try {
    await verifyRegistration(id, currentAdminPin);
    alert('Payment verified successfully.');
    await loadRegistrations();
  } catch (e) {
    alert(e.message || 'Could not verify payment.');
  }
}

/* =====================================================================
   EXPORT CSV
===================================================================== */

function exportCSV() {
  const headers = [
    'ID', 'First', 'Last', 'Age', 'Jersey', 'Phone', 'Email', 'Role',
    'T-Shirt', 'State', 'City', 'PlayerPhotoUrl', 'PaymentRef',
    'ScreenshotUrl', 'Amount', 'Paid', 'PaymentStatus', 'RegisteredAt', 'VerifiedAt'
  ];

  const rows = allRegs.map(r => [
    r.id, r.firstName, r.lastName, r.age, r.jersey, r.phone, r.email, r.role,
    r.tshirt, r.state, r.city, r.playerPhotoUrl || '', r.paymentRef,
    r.screenshotUrl, r.amount, r.paid ? 'Yes' : 'No', r.paymentStatus,
    r.registeredAt, r.verifiedAt || ''
  ]);

  const csv =
    headers.join(',') + '\n' +
    rows.map(row =>
      row.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')
    ).join('\n');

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

/* =====================================================================
   ESCAPE HTML
===================================================================== */

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}

/* =====================================================================
   PAGE LOAD
===================================================================== */

document.addEventListener('DOMContentLoaded', function () {
  generateUpiQr();
});
