const API_BASE = '/api';
let authToken = localStorage.getItem('dm_token') || '';
let userRole = localStorage.getItem('dm_role') || 'admin';
let isSuperAdminUser = localStorage.getItem('dm_super_admin') === 'true';
let farmersList = [];
let expensesList = [];

const isAdmin = () => userRole === 'admin';
const isSuperAdmin = () => isSuperAdminUser;
const isFarmerViewer = () => userRole === 'farmer_viewer';

const bnFormat = (num) => Number(num || 0).toLocaleString('bn-BD');

// DOM Elements
const loginScreen = document.getElementById('loginScreen');
const appContainer = document.getElementById('appContainer');
const loginForm = document.getElementById('loginForm');
const registerForm = document.getElementById('registerForm');
const toggleAuthMode = document.getElementById('toggleAuthMode');
const authSubtitle = document.getElementById('authSubtitle');
const loginError = document.getElementById('loginError');
const seasonFilter = document.getElementById('seasonFilter');

// Init
document.addEventListener('DOMContentLoaded', () => {
  restoreUiState();
  if (authToken) {
    showApp();
  }
  setupEventListeners();
});

function restoreUiState() {
  const savedSeason = localStorage.getItem('dm_season');
  if (savedSeason) seasonFilter.value = savedSeason;

  const savedTab = localStorage.getItem('dm_tab');
  if (savedTab && document.getElementById(savedTab)) {
    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === savedTab);
    });
    document.querySelectorAll('.tab-content').forEach((c) => {
      c.classList.toggle('active', c.id === savedTab);
    });
  }
}

function setupEventListeners() {
  loginForm.addEventListener('submit', handleLogin);
  registerForm.addEventListener('submit', handleRegister);
  toggleAuthMode.addEventListener('click', (e) => {
    e.preventDefault();
    loginError.textContent = '';
    const isLoginVisible = !loginForm.classList.contains('hidden');
    loginForm.classList.toggle('hidden', isLoginVisible);
    registerForm.classList.toggle('hidden', !isLoginVisible);
    authSubtitle.textContent = isLoginVisible
      ? 'আপনার নিজের মেশিনের হিসাব রাখতে অ্যাকাউন্ট খুলুন'
      : 'হিসাব দেখতে ও এন্ট্রি করতে লগইন করুন';
    toggleAuthMode.textContent = isLoginVisible
      ? 'আগে থেকেই অ্যাকাউন্ট আছে? লগইন করুন'
      : 'নতুন অ্যাকাউন্ট খুলুন';
  });
  document.getElementById('logoutBtn').addEventListener('click', logout);
  document.getElementById('setViewerPassBtn').addEventListener('click', () => {
    document.getElementById('headerDropdown').classList.add('hidden');
    document.getElementById('newLoginPassword').value = '';
    document.getElementById('newViewerPassword').value = '';
    document.getElementById('changePasswordModal').classList.remove('hidden');
  });
  document.getElementById('changePasswordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const loginPassword = document.getElementById('newLoginPassword').value.trim();
    const viewerPassword = document.getElementById('newViewerPassword').value.trim();
    try {
      const data = await apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ loginPassword, viewerPassword }),
      });
      document.getElementById('changePasswordModal').classList.add('hidden');
      alert(data.message);
    } catch (err) {
      alert(err.message);
    }
  });
  document.getElementById('printBtn').addEventListener('click', () => {
    document.getElementById('headerDropdown').classList.add('hidden');
    window.print();
  });

  document.getElementById('backupBtn').addEventListener('click', async () => {
    document.getElementById('headerDropdown').classList.add('hidden');
    try {
      const headers = { Authorization: `Bearer ${authToken}` };
      const [farmersRes, expensesRes] = await Promise.all([
        fetch(`${API_BASE}/farmers?season=${encodeURIComponent('সব')}`, { headers }),
        fetch(`${API_BASE}/expenses?season=${encodeURIComponent('সব')}`, { headers }),
      ]);
      if (!farmersRes.ok || !expensesRes.ok) {
        throw new Error('ব্যাকআপ ডেটা আনা যায়নি');
      }
      const [farmers, expenses] = await Promise.all([
        farmersRes.json(),
        expensesRes.json(),
      ]);
      const csvEscape = (v) => {
        const s = String(v ?? '').replace(/"/g, '""');
        return `"${s}"`;
      };
      const rows = [];
      rows.push(['কৃষকের হিসাব'].map(csvEscape).join(','));
      rows.push(['মৌসুম', 'নাম', 'ফোন', 'জমি (কাঠা)', 'দর', 'মোট বিল', 'জমা', 'বকেয়া', 'নোট'].map(csvEscape).join(','));
      for (const f of farmers) {
        rows.push([
          f.season || '',
          f.name || '',
          f.phone || '',
          f.katha ?? 0,
          f.ratePerKatha ?? 0,
          f.totalBill ?? 0,
          f.paidAmount ?? 0,
          f.dueAmount ?? 0,
          f.note || '',
        ].map(csvEscape).join(','));
      }
      rows.push('');
      rows.push(['মেশিন খরচ'].map(csvEscape).join(','));
      rows.push(['মৌসুম', 'তারিখ', 'বিবরণ', 'ধরন', 'টাকা', 'নোট'].map(csvEscape).join(','));
      for (const e of expenses) {
        rows.push([
          e.season || '',
          e.date ? String(e.date).slice(0, 10) : '',
          e.title || '',
          e.category || '',
          e.amount ?? 0,
          e.note || '',
        ].map(csvEscape).join(','));
      }
      const csvContent = '\uFEFF' + rows.join('\r\n');
      const blob = new Blob([csvContent], {
        type: 'text/csv;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hisab-backup-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err.message || 'ব্যাকআপ ডাউনলোড করতে সমস্যা হয়েছে');
    }
  });
  seasonFilter.addEventListener('change', () => {
    localStorage.setItem('dm_season', seasonFilter.value);
    document.getElementById('headerDropdown').classList.add('hidden');
    loadAllData();
  });

  // 3-dot dropdown menu
  const menuBtn = document.getElementById('menuToggleBtn');
  const dropdown = document.getElementById('headerDropdown');
  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    dropdown.classList.toggle('hidden');
  });
  document.addEventListener('click', (e) => {
    if (!dropdown.contains(e.target) && e.target !== menuBtn) {
      dropdown.classList.add('hidden');
    }
  });

  // Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetTab = btn.dataset.tab;
      localStorage.setItem('dm_tab', targetTab);
      history.pushState({ tab: targetTab }, '');
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach((c) => c.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(targetTab).classList.add('active');
    });
  });

  // Handle browser/mobile Back button
  window.addEventListener('popstate', () => {
    const openModal = document.querySelector('.modal:not(.hidden)');
    if (openModal) {
      openModal.classList.add('hidden');
      return;
    }
    const activeTab = document.querySelector('.tab-btn.active')?.dataset.tab;
    if (activeTab === 'expensesTab') {
      localStorage.setItem('dm_tab', 'farmersTab');
      document.querySelectorAll('.tab-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.tab === 'farmersTab');
      });
      document.querySelectorAll('.tab-content').forEach((c) => {
        c.classList.toggle('active', c.id === 'farmersTab');
      });
    }
  });

  // Close Modals
  document.querySelectorAll('[data-close]').forEach((el) => {
    el.addEventListener('click', () => {
      document.getElementById(el.dataset.close).classList.add('hidden');
    });
  });

  // Farmers
  document.getElementById('addFarmerBtn').addEventListener('click', () => openFarmerModal());
  document.getElementById('farmerForm').addEventListener('submit', saveFarmer);
  document.getElementById('farmerSearch').addEventListener('input', loadFarmers);
  document.getElementById('onlyDueFilter').addEventListener('change', loadFarmers);
  ['fKatha', 'fRate', 'fPaid'].forEach((id) => {
    document.getElementById(id).addEventListener('input', updateLiveCalc);
  });

  // Pay
  document.getElementById('payForm').addEventListener('submit', submitPayment);

  // Expenses
  document.getElementById('addExpenseBtn').addEventListener('click', () => openExpenseModal());
  document.getElementById('expenseForm').addEventListener('submit', saveExpense);
  document.getElementById('expenseCategoryFilter').addEventListener('change', loadExpenses);
}

async function apiFetch(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
      ...(options.headers || {}),
    },
  });
  if (res.status === 401) {
    logout();
    throw new Error('Unauthorized');
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'সমস্যা হয়েছে');
  return data;
}

async function handleLogin(e) {
  e.preventDefault();
  loginError.textContent = '';
  const phone = document.getElementById('loginPhone').value.trim();
  const password = document.getElementById('loginPassword').value;
  try {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      loginError.textContent = data.error || 'ভুল তথ্য';
      return;
    }
    saveAuthAndShow(data);
  } catch (err) {
    loginError.textContent = 'সার্ভারের সাথে সংযোগ করা যাচ্ছে না।';
  }
}

async function handleRegister(e) {
  e.preventDefault();
  loginError.textContent = '';
  const payload = {
    name: document.getElementById('regName').value.trim(),
    machineName: document.getElementById('regMachine').value.trim(),
    phone: document.getElementById('regPhone').value.trim(),
    password: document.getElementById('regPassword').value,
  };
  try {
    const res = await fetch(`${API_BASE}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      loginError.textContent = data.error || 'অ্যাকাউন্ট তৈরি করা যায়নি';
      return;
    }
    saveAuthAndShow(data);
  } catch (err) {
    loginError.textContent = 'সার্ভারের সাথে সংযোগ করা যাচ্ছে না।';
  }
}

function saveAuthAndShow(data) {
  authToken = data.token;
  userRole = data.role || 'admin';
  isSuperAdminUser = Boolean(data.isSuperAdmin);
  localStorage.setItem('dm_token', authToken);
  localStorage.setItem('dm_role', userRole);
  localStorage.setItem('dm_super_admin', String(isSuperAdminUser));
  if (data.user && data.user.machineName) {
    localStorage.setItem('dm_machine', data.user.machineName);
  }
  showApp();
}

function showApp() {
  loginScreen.classList.add('hidden');
  appContainer.classList.remove('hidden');
  const savedMachine = localStorage.getItem('dm_machine');
  if (savedMachine) {
    const h1 = document.querySelector('.header-center h1');
    if (h1) h1.innerHTML = `<span class="logo-sm">💧</span> ${escapeHtml(savedMachine)}`;
  }
  document.getElementById('addFarmerBtn').classList.toggle('hidden', !isAdmin());
  document.getElementById('addExpenseBtn').classList.toggle('hidden', !isAdmin());
  document.getElementById('setViewerPassBtn').classList.toggle('hidden', !isAdmin());
  document.getElementById('backupBtn').classList.toggle('hidden', !isAdmin());
  document.getElementById('manageUsersBtn').classList.toggle('hidden', !isSuperAdmin());
  const summaryGrid = document.querySelector('.summary-grid');
  if (summaryGrid) summaryGrid.classList.toggle('hidden', isFarmerViewer());
  const expensesTabBtn = document.querySelector('.tab-btn[data-tab="expensesTab"]');
  if (expensesTabBtn) expensesTabBtn.classList.toggle('hidden', isFarmerViewer());
  loadAllData();
}

function logout() {
  authToken = '';
  userRole = 'admin';
  isSuperAdminUser = false;
  localStorage.removeItem('dm_token');
  localStorage.removeItem('dm_role');
  localStorage.removeItem('dm_super_admin');
  appContainer.classList.add('hidden');
  loginScreen.classList.remove('hidden');
  document.getElementById('loginPassword').value = '';
}

async function loadAllData() {
  if (isFarmerViewer()) {
    await loadFarmers();
    return;
  }
  await Promise.all([loadSummary(), loadFarmers(), loadExpenses()]);
}

async function loadSummary() {
  try {
    const season = encodeURIComponent(seasonFilter.value);
    const data = await apiFetch(`/summary?season=${season}`);
    document.getElementById('sumKatha').textContent = `${bnFormat(data.totalKatha)} কাঠা`;
    document.getElementById('sumFarmers').textContent = `${bnFormat(data.farmerCount)} জন কৃষক`;
    document.getElementById('sumBill').textContent = `৳ ${bnFormat(data.totalBill)}`;
    document.getElementById('sumPaid').textContent = `৳ ${bnFormat(data.totalPaid)}`;
    document.getElementById('sumDue').textContent = `৳ ${bnFormat(data.totalDue)}`;
    document.getElementById('sumExpense').textContent = `৳ ${bnFormat(data.totalExpense)}`;

    const netEl = document.getElementById('sumNet');
    netEl.textContent = `৳ ${bnFormat(data.netCash)}`;
    netEl.className = `card-value ${data.netCash >= 0 ? 'text-green' : 'text-red'}`;
  } catch (err) {
    console.error(err);
  }
}

async function loadFarmers() {
  const tbody = document.getElementById('farmersTableBody');
  try {
    const season = encodeURIComponent(seasonFilter.value);
    const search = encodeURIComponent(document.getElementById('farmerSearch').value.trim());
    const onlyDue = document.getElementById('onlyDueFilter').checked;
    farmersList = await apiFetch(`/farmers?season=${season}&search=${search}&onlyDue=${onlyDue}`);

    if (farmersList.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty-cell">কোনো কৃষকের তথ্য পাওয়া যায়নি।</td></tr>';
      return;
    }

    tbody.innerHTML = farmersList
      .map(
        (f, idx) => `
      <tr>
        <td>${bnFormat(idx + 1)}</td>
        <td>
          <strong>${escapeHtml(f.name)}</strong>
          ${f.phone ? `<br><small style="color:#64748b">${escapeHtml(f.phone)}</small>` : ''}
        </td>
        <td>${bnFormat(f.katha)}</td>
        <td>৳ ${bnFormat(f.ratePerKatha)}</td>
        <td><strong>৳ ${bnFormat(f.totalBill)}</strong></td>
        <td class="text-green">${f.isMasked ? '—' : `৳ ${bnFormat(f.paidAmount)}`}</td>
        <td>
          ${
            f.isMasked
              ? '—'
              : f.dueAmount > 0
                ? `<span class="badge badge-due">বকেয়া ৳ ${bnFormat(f.dueAmount)}</span>`
                : `<span class="badge badge-paid">পরিশোধিত</span>`
          }
        </td>
        <td class="no-print">
          <div class="action-btns">
            ${
              isAdmin()
                ? `${
                    f.phone
                      ? `<a href="${getWhatsAppUrl(f)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm" title="WhatsApp মেসেজ পাঠান">💬 WhatsApp</a>`
                      : ''
                  }${
                    f.dueAmount > 0
                      ? `<button class="btn btn-primary btn-sm" onclick="openPayModal('${f._id}')">টাকা জমা</button>`
                      : ''
                  }
                  <button class="btn btn-outline btn-sm" onclick="openFarmerModal('${f._id}')">এডিট</button>
                  <button class="btn btn-danger-outline btn-sm" onclick="deleteFarmer('${f._id}')">মুছুন</button>`
                : '<small style="color:#94a3b8">শুধু দেখা</small>'
            }
          </div>
        </td>
      </tr>
    `
      )
      .join('');
  } catch (err) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">তথ্য লোড করতে সমস্যা হয়েছে।</td></tr>';
  }
}

function updateLiveCalc() {
  const katha = Number(document.getElementById('fKatha').value) || 0;
  const rate = Number(document.getElementById('fRate').value) || 0;
  const paid = Number(document.getElementById('fPaid').value) || 0;
  const total = Math.round(katha * rate);
  const due = Math.max(0, total - paid);
  document.getElementById('calcTotalBill').textContent = `৳ ${bnFormat(total)}`;
  document.getElementById('calcDue').textContent = `৳ ${bnFormat(due)}`;
}

window.openFarmerModal = function (id = null) {
  const modal = document.getElementById('farmerModal');
  document.getElementById('farmerForm').reset();
  document.getElementById('farmerId').value = '';

  if (id) {
    const f = farmersList.find((item) => item._id === id);
    if (!f) return;
    document.getElementById('farmerModalTitle').textContent = 'কৃষকের তথ্য এডিট করুন';
    document.getElementById('farmerId').value = f._id;
    document.getElementById('fName').value = f.name;
    document.getElementById('fPhone').value = f.phone || '';
    document.getElementById('fKatha').value = f.katha;
    document.getElementById('fRate').value = f.ratePerKatha;
    document.getElementById('fPaid').value = f.paidAmount;
    document.getElementById('fSeason').value = f.season || 'বোরো ২০২৬';
    document.getElementById('fNote').value = f.note || '';
  } else {
    document.getElementById('farmerModalTitle').textContent = 'নতুন কৃষক যোগ করুন';
    if (seasonFilter.value !== 'সব') {
      document.getElementById('fSeason').value = seasonFilter.value;
    }
  }
  updateLiveCalc();
  history.pushState({ modal: 'farmerModal' }, '');
  history.pushState({ modal: 'expenseModal' }, '');
  modal.classList.remove('hidden');
};

async function saveFarmer(e) {
  e.preventDefault();
  const id = document.getElementById('farmerId').value;
  const payload = {
    name: document.getElementById('fName').value.trim(),
    phone: document.getElementById('fPhone').value.trim(),
    katha: Number(document.getElementById('fKatha').value),
    ratePerKatha: Number(document.getElementById('fRate').value),
    paidAmount: Number(document.getElementById('fPaid').value) || 0,
    season: document.getElementById('fSeason').value,
    note: document.getElementById('fNote').value.trim(),
  };

  try {
    if (id) {
      await apiFetch(`/farmers/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
    } else {
      await apiFetch('/farmers', { method: 'POST', body: JSON.stringify(payload) });
    }
    document.getElementById('farmerModal').classList.add('hidden');
    loadAllData();
  } catch (err) {
    alert(err.message);
  }
}

window.openPayModal = function (id) {
  const f = farmersList.find((item) => item._id === id);
  if (!f) return;
  document.getElementById('payFarmerId').value = f._id;
  document.getElementById('payFarmerInfo').innerHTML =
    `<strong>${escapeHtml(f.name)}</strong><br>মোট বিল: ৳ ${bnFormat(f.totalBill)} | বকেয়া: <strong class="text-red">৳ ${bnFormat(f.dueAmount)}</strong>`;
  document.getElementById('payAmount').value = f.dueAmount;
  history.pushState({ modal: 'payModal' }, '');
  document.getElementById('payModal').classList.remove('hidden');
};

async function submitPayment(e) {
  e.preventDefault();
  const id = document.getElementById('payFarmerId').value;
  const amount = Number(document.getElementById('payAmount').value);
  try {
    await apiFetch(`/farmers/${id}/pay`, { method: 'POST', body: JSON.stringify({ amount }) });
    document.getElementById('payModal').classList.add('hidden');
    loadAllData();
  } catch (err) {
    alert(err.message);
  }
}

window.deleteFarmer = async function (id) {
  if (!confirm('আপনি কি নিশ্চিতভাবে এই কৃষকের হিসাব মুছে ফেলতে চান?')) return;
  try {
    await apiFetch(`/farmers/${id}`, { method: 'DELETE' });
    loadAllData();
  } catch (err) {
    alert(err.message);
  }
};

// Expenses
async function loadExpenses() {
  const tbody = document.getElementById('expensesTableBody');
  try {
    const season = encodeURIComponent(seasonFilter.value);
    const category = encodeURIComponent(document.getElementById('expenseCategoryFilter').value);
    expensesList = await apiFetch(`/expenses?season=${season}&category=${category}`);

    if (expensesList.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">কোনো খরচের তথ্য পাওয়া যায়নি।</td></tr>';
      return;
    }

    tbody.innerHTML = expensesList
      .map(
        (ex, idx) => `
      <tr>
        <td>${bnFormat(idx + 1)}</td>
        <td>${escapeHtml(ex.date || '')}</td>
        <td><strong>${escapeHtml(ex.category)}</strong></td>
        <td>${escapeHtml(ex.description || '-')}</td>
        <td class="text-orange"><strong>৳ ${bnFormat(ex.amount)}</strong></td>
        <td class="no-print">
          <div class="action-btns">
            ${
              isAdmin()
                ? `<button class="btn btn-outline btn-sm" onclick="openExpenseModal('${ex._id}')">এডিট</button>
                  <button class="btn btn-danger-outline btn-sm" onclick="deleteExpense('${ex._id}')">মুছুন</button>`
                : '<small style="color:#94a3b8">শুধু দেখা</small>'
            }
          </div>
        </td>
      </tr>
    `
      )
      .join('');
  } catch (err) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-cell">খরচের তথ্য লোড করা যায়নি।</td></tr>';
  }
}

window.openExpenseModal = function (id = null) {
  const modal = document.getElementById('expenseModal');
  document.getElementById('expenseForm').reset();
  document.getElementById('expenseId').value = '';
  document.getElementById('eDate').value = new Date().toISOString().split('T')[0];

  if (id) {
    const ex = expensesList.find((item) => item._id === id);
    if (!ex) return;
    document.getElementById('expenseModalTitle').textContent = 'খরচ এডিট করুন';
    document.getElementById('expenseId').value = ex._id;
    document.getElementById('eCategory').value = ex.category;
    document.getElementById('eAmount').value = ex.amount;
    document.getElementById('eDate').value = ex.date;
    document.getElementById('eSeason').value = ex.season || 'বোরো ২০২৬';
    document.getElementById('eDescription').value = ex.description || '';
  } else {
    document.getElementById('expenseModalTitle').textContent = 'নতুন খরচ যোগ করুন';
    if (seasonFilter.value !== 'সব') {
      document.getElementById('eSeason').value = seasonFilter.value;
    }
  }
  history.pushState({ modal: 'expenseModal' }, '');
  modal.classList.remove('hidden');
};

async function saveExpense(e) {
  e.preventDefault();
  const id = document.getElementById('expenseId').value;
  const payload = {
    category: document.getElementById('eCategory').value,
    amount: Number(document.getElementById('eAmount').value),
    date: document.getElementById('eDate').value,
    season: document.getElementById('eSeason').value,
    description: document.getElementById('eDescription').value.trim(),
  };

  try {
    if (id) {
      await apiFetch(`/expenses/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
    } else {
      await apiFetch('/expenses', { method: 'POST', body: JSON.stringify(payload) });
    }
    document.getElementById('expenseModal').classList.add('hidden');
    loadAllData();
  } catch (err) {
    alert(err.message);
  }
}

window.deleteExpense = async function (id) {
  if (!confirm('আপনি কি নিশ্চিতভাবে এই খরচটি মুছে ফেলতে চান?')) return;
  try {
    await apiFetch(`/expenses/${id}`, { method: 'DELETE' });
    loadAllData();
  } catch (err) {
    alert(err.message);
  }
};

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getWhatsAppUrl(f) {
  let digits = String(f.phone || '').replace(/\D/g, '');
  if (digits.startsWith('01') && digits.length === 11) {
    digits = '88' + digits;
  }
  const msg =
    `আসসালামু আলাইকুম।\n` +
    `ঢালুয়া জুম্মাবাড়ি সেচ-ম্যাশিন\n\n` +
    `গ্রাহক: ${f.name || ''}\n` +
    `জমি: ${bnFormat(f.katha)} কাঠা\n` +
    `মোট বিল: ৳ ${bnFormat(f.totalBill)}\n` +
    `জমা: ৳ ${bnFormat(f.paidAmount)}\n` +
    `বকেয়া: ৳ ${bnFormat(f.dueAmount)}\n\n` +
    `অনুগ্রহ করে আপনার বকেয়া বিল দ্রুত সময়ের মধ্যে পরিশোধ করুন।`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
}

// ==========================================
// Admin: User Management (View, Edit, Delete)
// ==========================================
let adminUsersCache = [];

document.getElementById('manageUsersBtn').addEventListener('click', () => {
  document.getElementById('headerDropdown').classList.add('hidden');
  document.getElementById('usersModal').classList.remove('hidden');
  loadAdminUsers();
});

async function loadAdminUsers() {
  const container = document.getElementById('usersListContainer');
  container.innerHTML = 'লোড হচ্ছে...';
  try {
    const users = await apiFetch('/admin/users');
    adminUsersCache = users;
    if (!users.length) {
      container.innerHTML = '<p style="text-align:center; padding:16px;">কোনো ইউজার পাওয়া যায়নি।</p>';
      return;
    }
    container.innerHTML = users
      .map(
        (u) => `
      <div style="border:1px solid #e2e8f0; border-radius:8px; padding:12px; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
        <div>
          <div style="font-weight:600;">${escapeHtml(u.name)}</div>
          <div style="font-size:0.9em; color:#475569;">📞 ${escapeHtml(u.phone)} | 💧 ${escapeHtml(u.machineName || '')}</div>
          <div style="font-size:0.85em; color:#64748b;">ভিউয়ার পাসওয়ার্ড: ${u.viewerPassword ? escapeHtml(u.viewerPassword) : 'নেই'}</div>
        </div>
        <div style="display:flex; gap:6px;">
          <button type="button" class="btn btn-outline" onclick="openEditUserModal('${u._id}')">✏️ এডিট</button>
          <button type="button" class="btn btn-outline text-red" onclick="deleteAdminUser('${u._id}', '${escapeHtml(u.name)}')">🗑️ ডিলিট</button>
        </div>
      </div>`
      )
      .join('');
  } catch (err) {
    container.innerHTML = `<p class="text-red">${escapeHtml(err.message || 'ইউজার লোড করা যায়নি।')}</p>`;
  }
}

window.openEditUserModal = function (id) {
  const user = adminUsersCache.find((u) => u._id === id);
  if (!user) return;
  document.getElementById('editUserId').value = user._id;
  document.getElementById('editUserName').value = user.name || '';
  document.getElementById('editUserMachineName').value = user.machineName || '';
  document.getElementById('editUserPhone').value = user.phone || '';
  document.getElementById('editUserViewerPass').value = user.viewerPassword || '';
  document.getElementById('editUserPassword').value = '';
  document.getElementById('editUserModal').classList.remove('hidden');
};

document.getElementById('editUserForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('editUserId').value;
  const payload = {
    name: document.getElementById('editUserName').value.trim(),
    machineName: document.getElementById('editUserMachineName').value.trim(),
    phone: document.getElementById('editUserPhone').value.trim(),
    viewerPassword: document.getElementById('editUserViewerPass').value.trim(),
  };
  const newPass = document.getElementById('editUserPassword').value.trim();
  if (newPass) payload.password = newPass;

  try {
    await apiFetch(`/admin/users/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    document.getElementById('editUserModal').classList.add('hidden');
    loadAdminUsers();
  } catch (err) {
    alert(err.message || 'ইউজার আপডেট করা যায়নি।');
  }
});

window.deleteAdminUser = async function (id, name) {
  if (!confirm(`আপনি কি নিশ্চিত "${name}" এবং তার সব হিসাব ডিলিট করতে চান?`)) return;
  try {
    await apiFetch(`/admin/users/${id}`, { method: 'DELETE' });
    loadAdminUsers();
  } catch (err) {
    alert(err.message || 'ইউজার ডিলিট করা যায়নি।');
  }
};
