/* Login & signup pages */
(function () {
  const loginForm = document.getElementById('login-form');
  const signupForm = document.getElementById('signup-form');

  function landing(role) {
    location.href = role === 'superadmin' ? 'admin.html' : 'app.html#/feed';
  }

  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const status = document.getElementById('l-status');
      const btn = document.getElementById('l-submit');
      status.textContent = ''; status.className = 'form-status';
      btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Logging in…';
      try {
        const res = await API.login(document.getElementById('l-email').value, document.getElementById('l-pass').value);
        landing(res.role);
      } catch (err) {
        status.textContent = err.message;
        status.classList.add('err');
        btn.disabled = false; btn.textContent = 'Login';
      }
    });
  }

  if (signupForm) {
    const usernameInput = document.getElementById('s-username');
    const usernameErr = document.getElementById('s-username-err');

    // Client-side username format check (uniqueness is enforced by the API)
    usernameInput.addEventListener('input', () => {
      const valid = /^[a-zA-Z0-9_]{3,20}$/.test(usernameInput.value);
      usernameErr.hidden = usernameInput.value === '' || valid;
    });

    signupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const status = document.getElementById('s-status');
      const btn = document.getElementById('s-submit');
      status.textContent = ''; status.className = 'form-status';
      const payload = {
        tenant: document.getElementById('s-tenant').value,
        name: document.getElementById('s-name').value,
        username: usernameInput.value.trim(),
        email: document.getElementById('s-email').value,
        password: document.getElementById('s-pass').value,
        plan: document.getElementById('s-plan').value
      };
      if (!/^[a-zA-Z0-9_]{3,20}$/.test(payload.username)) {
        usernameErr.hidden = false;
        usernameInput.focus();
        return;
      }
      usernameErr.hidden = true;
      btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Creating…';
      try {
        await API.signupTenant(payload);
        landing('admin');
      } catch (err) {
        status.textContent = err.message;
        status.classList.add('err');
        btn.disabled = false; btn.textContent = 'Start free trial';
      }
    });
  }
})();