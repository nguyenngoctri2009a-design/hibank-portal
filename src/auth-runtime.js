const register = document.documentElement.dataset.authView === 'register';
const form = document.getElementById(register ? 'member-register-form' : 'member-login-form');
const button = document.getElementById(register ? 'btn-register-submit' : 'btn-login-submit');
const error = document.getElementById('auth-route-error');
const notice = document.getElementById('auth-route-notice');
const value = id => document.getElementById(id).value;
if (!register) {
  try {
    const username = sessionStorage.getItem('hi_registered_username');
    if (username) {
      document.getElementById('login-user').value = username;
      sessionStorage.removeItem('hi_registered_username');
      notice.textContent = 'Đã tạo tài khoản. Đăng nhập rồi nhập code tiền để kích hoạt.';
      notice.hidden = false;
    }
  } catch {}
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  error.hidden = true; notice.hidden = true; button.disabled = true;
  const label = button.textContent;
  button.textContent = register ? 'Đang tạo tài khoản…' : 'Đang đăng nhập…';
  try {
    const body = register ? {
      action: 'register', bank: 'mb', username: value('reg-user'), password: value('reg-pass'),
      customerName: value('reg-name'), accountNumber: value('reg-acc'), phone: value('reg-phone'),
      pin: value('reg-pin'), otp: value('reg-pin')
    } : { username: value('login-user').trim(), password: value('login-pass') };
    const response = await fetch(register ? '/api/dispatch' : '/portal/mb/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    const data = await response.json();
    if (!response.ok || data.success !== true) throw new Error(data.message || 'Không hoàn tất được thao tác. Vui lòng thử lại.');
    if (register) {
      try { sessionStorage.setItem('hi_registered_username', data.username); } catch {}
      document.getElementById('reg-pass').value = '';
      document.getElementById('reg-pin').value = '';
      window.location.assign('/dang-nhap');
    } else {
      const token = data.token || data.user?.token;
      if (typeof token !== 'string' || !token || !data.user) throw new Error('Phản hồi đăng nhập không hợp lệ.');
      try { sessionStorage.setItem('mb_member_token_v1', token); sessionStorage.setItem('portal_mode_v1', 'mb'); }
      catch { throw new Error('Trình duyệt đang chặn lưu phiên đăng nhập. Cho phép lưu trữ rồi thử lại.'); }
      document.getElementById('login-pass').value = '';
      window.location.replace('/member');
    }
  } catch (problem) {
    error.textContent = problem.message || 'Không kết nối được máy chủ. Vui lòng thử lại.';
    error.hidden = false;
  } finally { button.disabled = false; button.textContent = label; }
});
