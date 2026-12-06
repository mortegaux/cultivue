import { state } from '../state.js';
import { enterApp } from '../app.js';
import { esc, toast, announce } from '../utils.js';

// ============================================
// === AUTH SCREENS
// ============================================
function showAuth() {
  state.user = null;
  document.getElementById('appLayout').hidden = true;
  const screen = document.getElementById('authScreen');
  screen.hidden = false;
  screen.innerHTML = `
    <div class="auth-card">
      <div class="brand">
        <img src="/favicon.svg" alt="" class="brand-logo" width="32" height="32">
        <span>CultiVue</span>
      </div>
      <h1 class="auth-heading">Sign in to your account</h1>
      <div class="auth-error" id="authError" role="alert"></div>
      <form id="loginForm">
        <div class="form-group">
          <label for="login-username">Username</label>
          <input class="form-input" id="login-username" name="username" autocomplete="username" required aria-required="true">
        </div>
        <div class="form-group">
          <label for="login-password">Password</label>
          <input class="form-input" id="login-password" name="password" type="password" autocomplete="current-password" required aria-required="true">
        </div>
        <button class="btn btn-primary btn-full" type="submit">Sign In</button>
      </form>
    </div>
  `;
  document.getElementById('login-username').focus();
  document.getElementById('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const result = await API.login(fd.get('username'), fd.get('password'));
      if (result.error) { showAuthError(result.error); return; }
      state.user = result.user;
      if (state.user.must_change_password) { showChangePassword(true); }
      else { await enterApp(); }
    } catch (err) { showAuthError('Login failed'); }
  });
}

function showSetupWizard() {
  document.getElementById('appLayout').hidden = true;
  const screen = document.getElementById('authScreen');
  screen.hidden = false;
  let wizardStep = 1;
  const wizardData = { admin: {}, settings: { default_units: 'metric', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' }, garden_types: [] };

  function renderWizardStep() {
    const totalSteps = 3;
    const progressPct = (wizardStep / totalSteps) * 100;

    let stepContent = '';
    if (wizardStep === 1) {
      stepContent = `
        <h2>Step 1: Create Admin Account</h2>
        <p class="wizard-desc">Set up the administrator account for your CultiVue instance.</p>
        <div class="form-group">
          <label for="wiz-username">Username <span class="required" aria-hidden="true">*</span></label>
          <input class="form-input" id="wiz-username" name="username" required aria-required="true" minlength="3" maxlength="30" pattern="[a-zA-Z0-9_.-]+" value="${esc(wizardData.admin.username || '')}">
        </div>
        <div class="form-group">
          <label for="wiz-display">Display Name <span class="required" aria-hidden="true">*</span></label>
          <input class="form-input" id="wiz-display" name="display_name" required aria-required="true" maxlength="50" value="${esc(wizardData.admin.display_name || '')}">
        </div>
        <div class="form-group">
          <label for="wiz-password">Password <span class="required" aria-hidden="true">*</span></label>
          <input class="form-input" id="wiz-password" name="password" type="password" autocomplete="new-password" required aria-required="true" minlength="8">
          <div class="form-hint">Min 8 characters, at least 1 letter and 1 number</div>
        </div>
        <div class="form-group">
          <label for="wiz-confirm">Confirm Password <span class="required" aria-hidden="true">*</span></label>
          <input class="form-input" id="wiz-confirm" name="confirm" type="password" autocomplete="new-password" required aria-required="true">
        </div>`;
    } else if (wizardStep === 2) {
      stepContent = `
        <h2>Step 2: Preferences</h2>
        <p class="wizard-desc">Configure your CultiVue preferences.</p>
        <div class="form-group">
          <label for="wiz-units">Default Units</label>
          <select class="form-input" id="wiz-units" name="default_units">
            <option value="metric" ${wizardData.settings.default_units === 'metric' ? 'selected' : ''}>Metric (°C, cm)</option>
            <option value="imperial" ${wizardData.settings.default_units === 'imperial' ? 'selected' : ''}>Imperial (°F, in)</option>
          </select>
        </div>
        <div class="form-group">
          <label for="wiz-tz">Timezone</label>
          <input class="form-input" id="wiz-tz" name="timezone" value="${esc(wizardData.settings.timezone)}">
        </div>`;
    } else if (wizardStep === 3) {
      stepContent = `
        <h2>Step 3: Garden Types</h2>
        <p class="wizard-desc">Choose which garden categories to enable. You can change this later in Settings.</p>
        <div id="wizGardenTypes">Loading...</div>`;
    }

    screen.innerHTML = `
      <div class="auth-card auth-card-wide">
        <div class="brand">
          <img src="/favicon.svg" alt="" class="brand-logo" width="32" height="32">
          <span>CultiVue Setup</span>
        </div>
        <div class="wizard-progress" role="progressbar" aria-valuenow="${wizardStep}" aria-valuemin="1" aria-valuemax="${totalSteps}" aria-label="Setup progress">
          <div class="wizard-progress-bar" style="width:${progressPct}%"></div>
        </div>
        <div class="wizard-step-indicator">Step ${wizardStep} of ${totalSteps}</div>
        <div class="auth-error" id="authError" role="alert"></div>
        <form id="wizardForm" novalidate>
          ${stepContent}
          <div class="wizard-actions">
            ${wizardStep > 1 ? '<button type="button" class="btn btn-secondary" id="wizBack">Back</button>' : '<div></div>'}
            ${wizardStep < totalSteps ? '<button type="button" class="btn btn-primary" id="wizNext">Next</button>' : '<button type="submit" class="btn btn-primary">Complete Setup</button>'}
          </div>
        </form>
      </div>
    `;

    // Load garden types for step 3
    if (wizardStep === 3) {
      loadWizardGardenTypes();
    }

    const backBtn = document.getElementById('wizBack');
    const nextBtn = document.getElementById('wizNext');
    if (backBtn) backBtn.addEventListener('click', () => { saveCurrentStep(); wizardStep--; renderWizardStep(); });
    if (nextBtn) nextBtn.addEventListener('click', () => { if (validateCurrentStep()) { saveCurrentStep(); wizardStep++; renderWizardStep(); } });

    document.getElementById('wizardForm').addEventListener('submit', async e => {
      e.preventDefault();
      saveCurrentStep();
      try {
        const result = await API.setupWizard(wizardData);
        if (result.error) { showAuthError(result.error); return; }
        state.user = result.user;
        toast('Setup completed successfully!');
        await enterApp();
      } catch (err) { showAuthError('Setup failed. Please try again.'); }
    });

    announce(`Setup wizard step ${wizardStep} of ${totalSteps}`);
  }

  async function loadWizardGardenTypes() {
    try {
      const types = await API.request('GET', '/api/garden-types');
      const categories = {};
      for (const t of types) {
        if (!categories[t.category]) categories[t.category] = [];
        categories[t.category].push(t);
      }
      const el = document.getElementById('wizGardenTypes');
      if (!el) return;
      const catNames = { hydroponic: 'Hydroponic', soil: 'Soil', container: 'Container', aquaponics: 'Aquaponics' };
      // If no selections yet, default to all enabled
      if (!wizardData.garden_types.length) {
        wizardData.garden_types = types.filter(t => t.is_enabled).map(t => t.id);
      }
      el.innerHTML = Object.entries(categories).map(([cat, items]) => `
        <fieldset class="wizard-category">
          <legend>${catNames[cat] || cat}</legend>
          <div class="wizard-type-grid">
            ${items.map(t => `
              <label class="wizard-type-option">
                <input type="checkbox" name="garden_type" value="${t.id}" ${wizardData.garden_types.includes(t.id) ? 'checked' : ''}>
                <span>${esc(t.display_name)}</span>
              </label>
            `).join('')}
          </div>
        </fieldset>
      `).join('');
    } catch {
      const el = document.getElementById('wizGardenTypes');
      if (el) el.innerHTML = '<p>Could not load garden types. They can be configured later in Settings.</p>';
    }
  }

  function saveCurrentStep() {
    if (wizardStep === 1) {
      const form = document.getElementById('wizardForm');
      wizardData.admin.username = form.querySelector('[name="username"]')?.value || '';
      wizardData.admin.display_name = form.querySelector('[name="display_name"]')?.value || '';
      wizardData.admin.password = form.querySelector('[name="password"]')?.value || '';
    } else if (wizardStep === 2) {
      const form = document.getElementById('wizardForm');
      wizardData.settings.default_units = form.querySelector('[name="default_units"]')?.value || 'metric';
      wizardData.settings.timezone = form.querySelector('[name="timezone"]')?.value || 'UTC';
    } else if (wizardStep === 3) {
      wizardData.garden_types = [...document.querySelectorAll('[name="garden_type"]:checked')].map(el => el.value);
    }
  }

  function validateCurrentStep() {
    if (wizardStep === 1) {
      const form = document.getElementById('wizardForm');
      const u = form.querySelector('[name="username"]')?.value?.trim();
      const d = form.querySelector('[name="display_name"]')?.value?.trim();
      const p = form.querySelector('[name="password"]')?.value;
      const c = form.querySelector('[name="confirm"]')?.value;
      if (!u || u.length < 3) { showAuthError('Username must be at least 3 characters'); return false; }
      if (!d) { showAuthError('Display name is required'); return false; }
      if (!p || p.length < 8) { showAuthError('Password must be at least 8 characters'); return false; }
      if (!/[a-zA-Z]/.test(p) || !/[0-9]/.test(p)) { showAuthError('Password must contain at least 1 letter and 1 number'); return false; }
      if (p !== c) { showAuthError('Passwords do not match'); return false; }
    }
    return true;
  }

  renderWizardStep();
}

function showChangePassword(forced) {
  document.getElementById('appLayout').hidden = true;
  const screen = document.getElementById('authScreen');
  screen.hidden = false;
  screen.innerHTML = `
    <div class="auth-card">
      <div class="brand">
        <img src="/favicon.svg" alt="" class="brand-logo" width="32" height="32">
        <span>CultiVue</span>
      </div>
      <h1 class="auth-heading">${forced ? 'Password Change Required' : 'Change Password'}</h1>
      ${forced ? '<p class="wizard-desc">Your administrator has set a temporary password. Please choose a new password.</p>' : ''}
      <div class="auth-error" id="authError" role="alert"></div>
      <form id="changePasswordForm">
        <div class="form-group">
          <label for="cp-current">${forced ? 'Temporary Password' : 'Current Password'}</label>
          <input class="form-input" id="cp-current" name="current_password" type="password" required aria-required="true">
        </div>
        <div class="form-group">
          <label for="cp-new">New Password</label>
          <input class="form-input" id="cp-new" name="new_password" type="password" autocomplete="new-password" required aria-required="true" minlength="8">
          <div class="form-hint">Min 8 characters, at least 1 letter and 1 number</div>
        </div>
        <div class="form-group">
          <label for="cp-confirm">Confirm New Password</label>
          <input class="form-input" id="cp-confirm" name="confirm" type="password" autocomplete="new-password" required aria-required="true">
        </div>
        <button class="btn btn-primary btn-full" type="submit">Set New Password</button>
      </form>
      ${!forced ? '<div class="auth-toggle"><button type="button" class="link-btn" id="cpCancel">Cancel</button></div>' : ''}
    </div>
  `;
  const cancelBtn = document.getElementById('cpCancel');
  if (cancelBtn) cancelBtn.addEventListener('click', () => enterApp());
  document.getElementById('changePasswordForm').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    if (fd.get('new_password') !== fd.get('confirm')) { showAuthError('Passwords do not match'); return; }
    try {
      const result = await API.changePassword(fd.get('current_password'), fd.get('new_password'));
      if (result.error) { showAuthError(result.error); return; }
      state.user.must_change_password = false;
      toast('Password changed successfully');
      await enterApp();
    } catch (err) { showAuthError('Password change failed'); }
  });
}

function showAuthError(msg) {
  const el = document.getElementById('authError');
  if (el) { el.textContent = msg; el.classList.add('visible'); announce(msg); }
}


export { showAuth, showSetupWizard, showChangePassword };
