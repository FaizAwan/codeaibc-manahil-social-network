/* Marketing pages: mobile nav + contact form */
(function () {
  const burger = document.getElementById('burger');
  const links = document.getElementById('navlinks');
  if (burger && links) {
    burger.addEventListener('click', () => {
      const open = links.classList.toggle('open');
      burger.setAttribute('aria-expanded', open);
    });
  }

  const form = document.getElementById('contact-form');
  if (!form) return;

  const status = document.getElementById('c-status');
  const submit = document.getElementById('c-submit');
  const showErr = (name, on) => {
    const el = form.querySelector(`[data-err="${name}"]`);
    if (el) el.hidden = !on;
    form.querySelector(`[name="${name}"]`).setAttribute('aria-invalid', on);
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    status.textContent = '';
    status.className = 'form-status';
    const data = {
      name: form.name.value.trim(),
      email: form.email.value.trim(),
      message: form.message.value.trim()
    };
    let ok = true;
    showErr('name', data.name.length < 2); if (data.name.length < 2) ok = false;
    const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data.email);
    showErr('email', !emailOk); if (!emailOk) ok = false;
    showErr('message', data.message.length < 10); if (data.message.length < 10) ok = false;
    if (!ok) return;

    submit.disabled = true;
    submit.innerHTML = '<span class="spinner"></span> Sending…';
    try {
      await API.contact(data);
      status.textContent = '✓ Message sent! We will reply within one business day.';
      status.classList.add('ok');
      form.reset();
    } catch (err) {
      status.textContent = err.message || 'Something went wrong. Please try again.';
      status.classList.add('err');
    } finally {
      submit.disabled = false;
      submit.textContent = 'Send message';
    }
  });
})();