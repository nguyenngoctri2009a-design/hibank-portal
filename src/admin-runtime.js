function getAdminKey() {
      return sessionStorage.getItem('mb_admin_key') || '';
    }

    function checkAdminAuth() {
      const saved = getAdminKey();
      if (saved) {
        document.getElementById('admin-lock-view').style.display = 'none';
        document.getElementById('admin-main-view').style.display = 'block';
        return true;
      } else {
        document.getElementById('admin-lock-view').style.display = 'flex';
        document.getElementById('admin-main-view').style.display = 'none';
        return false;
      }
    }

    async function unlockAdmin(keyInput) {
      if (!keyInput) return;
      const btn = document.getElementById('btn-unlock-admin');
      const err = document.getElementById('key-error');
      btn.disabled = true;
      btn.textContent = 'Đang xác thực...';

      try {
        const res = await fetch('/api/dispatch', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-key': keyInput
          },
          body: JSON.stringify({
            action: 'verify_key',
            key: keyInput
          })
        });
        const data = await res.json();
        if (data && data.success) {
          sessionStorage.setItem('mb_admin_key', keyInput);
          err.style.display = 'none';
          document.getElementById('admin-lock-view').style.display = 'none';
          document.getElementById('admin-main-view').style.display = 'block';
          loadAdminData();
          log('✅ Đã mở khóa phiên quản trị viên thành công.');
        } else {
          err.textContent = '❌ Mã khóa bảo mật không chính xác. Vui lòng nhập lại!';
          err.style.display = 'block';
          document.getElementById('input-admin-key').focus();
        }
      } catch (e) {
        err.textContent = '❌ Lỗi kết nối: ' + e.message;
        err.style.display = 'block';
      } finally {
        btn.disabled = false;
        btn.textContent = 'Đăng nhập';
      }
    }

    function lockAdmin() {
      sessionStorage.removeItem('mb_admin_key');
      document.getElementById('input-admin-key').value = '';
      document.getElementById('key-error').style.display = 'none';
      checkAdminAuth();
      log('🔒 Đã khóa lại cổng quản trị Admin.');
    }

    document.getElementById('admin-key-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const val = document.getElementById('input-admin-key').value.trim();
      unlockAdmin(val);
    });

    const logBox = document.getElementById('admin-log');

    function log(msg) {
      const time = new Date().toLocaleTimeString();
      if (logBox) logBox.textContent = `[${time}] ${msg}\n` + logBox.textContent;
    }

    // 🎲 Tạo STK ngẫu nhiên đẹp
    function generateRandomAcc() {
      const luckyPrefixes = ['8888', '9999', '6666', '7777', '1900', '0988', '1234'];
      const prefix = luckyPrefixes[Math.floor(Math.random() * luckyPrefixes.length)];
      const suffix = Math.floor(100000 + Math.random() * 900000);
      const generated = `${prefix}${suffix}`.slice(0, 10);
      document.getElementById('new-acc').value = generated;
      if (!document.getElementById('new-phone').value) {
        document.getElementById('new-phone').value = '09' + Math.floor(10000000 + Math.random() * 90000000);
      }
      log(`🎲 Đã tạo gợi ý STK đẹp: ${generated}`);
    }

    // 📱 Tạo SĐT ngẫu nhiên
    function generateRandomPhone() {
      const heads = ['098', '097', '096', '086', '090', '093', '089'];
      const head = heads[Math.floor(Math.random() * heads.length)];
      const tail = Math.floor(1000000 + Math.random() * 9000000);
      const phone = `${head}${tail}`.slice(0, 10);
      document.getElementById('new-phone').value = phone;
      log(`📱 Đã tạo gợi ý SĐT: ${phone}`);
    }

    let accountItems = [];
    let accountLoadVersion = 0;
    const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    function accountInfo(key, item) {
      return { key, username: String(item.TK ?? item.username ?? key), number: String(item.STK ?? item.accountNumber ?? item.stk ?? key),
        password: String(item.MK ?? item.password ?? ''), pin: String(item.OTP ?? item.otp ?? ''),
        name: String(item.customerName ?? item.accountName ?? '').toUpperCase(), phone: String(item.phone ?? item.sdt ?? ''),
        balance: Number(item.balance ?? item.TIEN ?? 0), recipients: item.recipients || {} };
    }
    async function copyClientInfo(key) {
      try {
        const response = await fetch('/api/dispatch?ts=' + Date.now(), { headers: { 'x-admin-key': getAdminKey() }, cache: 'no-store' });
        const result = await response.json();
        if (!response.ok || !result.success || !result.accounts?.[key]) throw new Error('Không tải được tài khoản để sao chép');
        const a = accountInfo(key, result.accounts[key]);
        const text = ['MÔ PHỎNG — KHÔNG PHẢI TIỀN THẬT', 'THÔNG TIN TÀI KHOẢN', 'Link đăng nhập: ' + new URL('./', location.href).href,
          'Tên đăng nhập: ' + a.username, 'Mật khẩu: ' + a.password, 'PIN: ' + a.pin,
          'Số tài khoản: ' + a.number, 'Chủ tài khoản: ' + a.name, 'Số điện thoại: ' + a.phone,
          'Số dư: ' + a.balance.toLocaleString('vi-VN') + ' VND'].join('\n');
        try { await navigator.clipboard.writeText(text); log('Đã sao chép tài khoản [' + a.username + ']'); }
        catch { prompt('Sao chép thông tin tài khoản:', text); }
      } catch (error) { alert(error.message); }
    }
    async function changeRecipient(index, number, bank) {
      const a = accountItems[index];
      if (!a) return;
      const card = document.querySelector('[data-account-index="' + index + '"]');
      const deleting = number !== undefined;
      const payload = { action: deleting ? 'delete_recipient' : 'save_recipient', owner: a.key,
        recipientNumber: deleting ? number : card.querySelector('[name="recipient-number"]').value.trim(),
        bankCode: deleting ? bank : card.querySelector('[name="recipient-bank"]').value,
        customerName: deleting ? '' : card.querySelector('[name="recipient-name"]').value.trim() };
      if (deleting && !confirm('Xóa STK ' + number + ' khỏi riêng acc ' + a.username + '?')) return;
      try {
        const response = await fetch('/api/dispatch', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-key': getAdminKey() }, body: JSON.stringify(payload) });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message || 'Không lưu được danh bạ');
        await loadAdminData();
      } catch (error) { alert(error.message); }
    }
    async function loadAdminData(preserveEdits = false) {
      if (!checkAdminAuth()) return;
      const version = ++accountLoadVersion;
      try {
        const response = await fetch('/api/dispatch?ts=' + Date.now(), { headers: { 'x-admin-key': getAdminKey() }, cache: 'no-store' });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || data.error || 'Không tải được danh sách');
        if (version !== accountLoadVersion) return;
        if (preserveEdits && (document.querySelector('.recipient-form:focus-within') || Array.from(document.querySelectorAll('.recipient-form input')).some(input => input.value))) return;
        accountItems = Object.entries(data.accounts || {}).filter(([, item]) => item).map(([key, item]) => accountInfo(key, item));
        document.getElementById('kpi-total-acc').textContent = accountItems.length;
        document.getElementById('badge-total-acc').textContent = accountItems.length;
        document.getElementById('kpi-total-bal').textContent = accountItems.reduce((sum, a) => sum + a.balance, 0).toLocaleString('vi-VN') + ' VND';
        const grid = document.getElementById('accounts-cards-grid');
        const openAccountKeys = new Set(Array.from(grid.querySelectorAll('.account-card[open]'), card => card.dataset.accountKey));
        grid.innerHTML = '';
        if (!accountItems.length) { grid.textContent = 'Chưa có tài khoản. Hãy tạo tài khoản mới bên dưới.'; return; }
        accountItems.forEach((a, index) => {
          const card = document.createElement('details'); card.className = 't1-kpi-card account-card'; card.dataset.accountIndex = index;
          card.dataset.accountKey = a.key;
          card.open = openAccountKeys.has(a.key);
          const field = (label, value) => '<div><dt>' + label + '</dt><dd>' + escapeHtml(value) + '</dd></div>';
          card.innerHTML = '<summary>' + escapeHtml(a.name || a.username) + '</summary><div class="account-details">' +
            '<dl class="account-fields">' + field('Tên đăng nhập', a.username) + field('Mật khẩu', a.password) + field('PIN', a.pin) + field('Số dư (VND)', a.balance.toLocaleString('vi-VN')) + field('Số tài khoản', a.number) + field('Chủ tài khoản', a.name) + field('Số điện thoại', a.phone) + '</dl>' +
            '<div class="account-actions"></div><section class="account-recipients"><h4>STK và tên riêng của acc này</h4><div class="recipient-list"></div>' +
            '<form class="recipient-form"><label>Ngân hàng<select name="recipient-bank" class="t1-select">' + PORTAL_BANKS.map(b => '<option value="' + escapeHtml(b.code) + '">' + escapeHtml(b.shortName + ' — ' + b.name) + '</option>').join('') + '</select></label>' +
            '<label>Số tài khoản<input name="recipient-number" class="t1-input" inputmode="numeric" pattern="[0-9]+" required></label><label>Tên riêng<input name="recipient-name" class="t1-input" required></label><button class="t1-btn t1-btn-primary">+ Thêm STK vào acc này</button></form></section></div>';
          const actions = card.querySelector('.account-actions');
          for (const [label, handler] of [['Sao chép', () => copyClientInfo(a.key)], ['Sửa', () => openEditAccountModal(a.key)], ['Số dư', () => promptUpdateBalance(a.key, a.balance)], ['Cộng tiền', () => openDepositModal(a.key)], ['Xóa acc', () => deleteAccount(a.key)]]) {
            const button = document.createElement('button'); button.className = 't1-btn t1-btn-secondary'; button.textContent = label; button.onclick = handler; actions.append(button);
          }
          const list = card.querySelector('.recipient-list');
          const recipients = Object.values(a.recipients).filter(r => r && r.accountNumber);
          if (!recipients.length) list.textContent = 'Chưa thêm STK riêng.';
          for (const r of recipients) {
            const row = document.createElement('div'); row.className = 'recipient-row';
            const text = document.createElement('span'); text.textContent = [PORTAL_BANKS.find(bank => bank.code === (r.bankCode || 'MB'))?.shortName || r.bankCode || 'MB', r.accountNumber, r.customerName || r.accountName || ''].join(' · ');
            const remove = document.createElement('button'); remove.className = 't1-btn t1-btn-danger'; remove.textContent = 'Xóa'; remove.onclick = () => changeRecipient(index, String(r.accountNumber), r.bankCode || 'MB');
            row.append(text, remove); list.append(row);
          }
          card.querySelector('form').onsubmit = e => { e.preventDefault(); changeRecipient(index); };
          grid.append(card);
        });
      } catch (error) { log('Lỗi tải dữ liệu: ' + error.message); }
    }

    // 2. TẠO MỚI TÀI KHOẢN (ĐẦY ĐỦ TK, MK, SĐT, SỐ DƯ, OTP)
    document.getElementById('btn-create-acc').addEventListener('click', async () => {
      const rawAcc = document.getElementById('new-acc').value.trim();
      const pass = document.getElementById('new-pass').value;
      const stk = document.getElementById('new-stk').value.trim() || rawAcc;
      const phone = document.getElementById('new-phone').value.trim();
      const name = document.getElementById('new-name').value.trim().toUpperCase();
      const bal = Number(document.getElementById('new-bal').value);
      const otp = document.getElementById('new-otp').value.trim();
      const tier = document.getElementById('new-tier').value;

      if (!rawAcc) {
        alert('Vui lòng nhập số tài khoản hoặc username MB mới!');
        return;
      }
      if (!pass) {
        alert('Vui lòng nhập mật khẩu đăng nhập!');
        return;
      }
      if (!name) {
        alert('Vui lòng nhập tên khách hàng / chủ tài khoản!');
        return;
      }

      if (!Number.isSafeInteger(bal) || bal < 0 || !/^\d{6}$/.test(otp)) { alert('Nhập số tiền nguyên không âm và PIN đúng 6 chữ số.'); return; }
      const num = rawAcc;
      const btn = document.getElementById('btn-create-acc');
      btn.disabled = true;
      btn.textContent = 'Đang khởi tạo tài khoản...';

      try {
        const key = getAdminKey();
        const res = await fetch('/api/dispatch', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-key': key
          },
          body: JSON.stringify({
            action: 'save_account',
            admin_key: key,
            username: num,
            accountNumber: stk,
            password: pass,
            phone: phone || num,
            sdt: phone || num,
            otp: otp,
            accountName: name,
            customerName: name,
            balance: bal,
            tier: tier
          })
        });
        const data = await res.json();
        if (data.success) {
          log(`✅ Đã tạo mới tài khoản [${num}] ${name} | MK: ${pass} | SĐT: ${phone || num} | OTP: ${otp} | Số dư: ${bal.toLocaleString()} đ`);

          await copyClientInfo(data.data?._folder || data.data?.username || num);

          document.getElementById('new-acc').value = '';
          document.getElementById('new-stk').value = '';
          document.getElementById('new-name').value = '';
          document.getElementById('new-phone').value = '';
          await loadAdminData();
        } else {
          alert('Lỗi tạo tài khoản: ' + (data.error || data.message));
        }
      } catch (err) {
        log(`❌ Lỗi: ${err.message}`);
        alert('Lỗi: ' + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Tạo tài khoản';
      }
    });

    // =========================================================================
    // 3.5. CỘNG TIỀN VÀO TÀI KHOẢN (DEPOSIT / ADD FUNDS MODAL T1 PRO)
    // =========================================================================
    let depositTargetAcc = null;
    let depositTargetBal = 0;

    async function openDepositModal(identifier) {
      try {
        const res = await fetch(`/api/dispatch?ts=${Date.now()}`, {
          headers: { 'x-admin-key': getAdminKey() }
        });
        const data = await res.json();
        const accounts = data.accounts || {};

        let acc = null;
        let targetId = identifier;

        if (targetId && accounts[targetId]) {
          acc = accounts[targetId];
        } else {
          for (const [k, v] of Object.entries(accounts)) {
            const stk = String(v.accountNumber || v.STK || v.stk || '').trim();
            const tk = String(v.username || v.TK || '').trim().toLowerCase();
            if (stk === String(targetId).trim() || tk === String(targetId).trim().toLowerCase() || k.toLowerCase() === String(targetId).trim().toLowerCase()) {
              acc = v;
              break;
            }
          }
        }



        if (!acc) {
          alert('Chưa có tài khoản nào trên hệ thống!');
          return;
        }

        depositTargetAcc = acc._folder || targetId;
        depositTargetBal = typeof acc.balance === 'number' ? acc.balance : (typeof acc.TIEN === 'number' ? acc.TIEN : 0);
        const name = (acc.customerName || acc.accountName || acc.TK || depositTargetAcc).toUpperCase();
        const tier = acc.tier || 'MB Priority Digital';

        document.getElementById('deposit-acc-num').textContent = acc.accountNumber || acc.STK || depositTargetAcc;
        document.getElementById('deposit-acc-name').textContent = name;
        document.getElementById('deposit-current-bal').textContent = Number(depositTargetBal).toLocaleString('vi-VN') + ' đ';
        document.getElementById('deposit-acc-tier').textContent = tier;

        document.getElementById('deposit-amount').value = '';
        document.getElementById('deposit-sender-name').value = 'NGAN HANG TMCP QUAN DOI (MB)';
        document.getElementById('deposit-note').value = `Nap tien vao tai khoan ${depositTargetAcc}`;
        updateDepositPreview();

        document.getElementById('modal-deposit-acc').style.display = 'flex';
        document.getElementById('deposit-amount').focus();
      } catch (err) {
        alert('Lỗi mở hộp thoại cộng tiền: ' + err.message);
      }
    }

    function closeDepositModal() {
      document.getElementById('modal-deposit-acc').style.display = 'none';
      depositTargetAcc = null;
      depositTargetBal = 0;
    }

    function setDepositAmount(amount) {
      document.getElementById('deposit-amount').value = amount;
      updateDepositPreview();
    }

    function updateDepositPreview() {
      const amt = Number(document.getElementById('deposit-amount').value) || 0;
      const futureBal = depositTargetBal + amt;
      const txtPreview = document.getElementById('deposit-preview-text');
      const boxFuture = document.getElementById('deposit-future-bal');

      if (amt > 0) {
        if (txtPreview) txtPreview.textContent = `(+${amt.toLocaleString('vi-VN')} đ)`;
        if (boxFuture) boxFuture.textContent = `${Number(depositTargetBal).toLocaleString('vi-VN')} đ ➔ ${Number(futureBal).toLocaleString('vi-VN')} đ`;
      } else {
        if (txtPreview) txtPreview.textContent = '';
        if (boxFuture) boxFuture.textContent = `${Number(depositTargetBal).toLocaleString('vi-VN')} đ`;
      }
    }

    async function submitDeposit() {
      if (!depositTargetAcc) return;
      const amt = Number(document.getElementById('deposit-amount').value);
      if (!amt || isNaN(amt) || amt <= 0) {
        alert('Vui lòng nhập số tiền cộng hợp lệ (> 0 VND)!');
        document.getElementById('deposit-amount').focus();
        return;
      }

      const senderBank = document.getElementById('deposit-sender-bank').value;
      const senderName = document.getElementById('deposit-sender-name').value.trim().toUpperCase() || 'NGAN HANG TMCP QUAN DOI (MB)';
      const note = document.getElementById('deposit-note').value.trim() || `Nhan tien tu ${senderName}`;

      const btn = document.getElementById('btn-submit-deposit');
      btn.disabled = true;
      btn.textContent = 'Đang xử lý cộng tiền...';

      try {
        const key = getAdminKey();
        const res = await fetch('/api/dispatch', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-key': key
          },
          body: JSON.stringify({
            action: 'deposit',
            admin_key: key,
            accountNumber: depositTargetAcc,
            amount: amt,
            senderBank: senderBank,
            senderName: senderName,
            description: note,
            note: note
          })
        });

        const data = await res.json();
        if (data.success) {
          log(`💵 CỘNG TIỀN THÀNH CÔNG: +${amt.toLocaleString('vi-VN')} đ vào TK [${depositTargetAcc}] | Số dư mới: ${Number(data.newBalance || data.balance).toLocaleString('vi-VN')} đ | Người gửi: ${senderName}`);
          alert(`✅ CỘNG TIỀN THÀNH CÔNG!\n\nTài khoản: ${depositTargetAcc}\nSố tiền cộng: +${amt.toLocaleString('vi-VN')} VND\nSố dư mới: ${Number(data.newBalance || data.balance).toLocaleString('vi-VN')} VND\nNgười gửi: ${senderName}\nNội dung: ${note}`);
          closeDepositModal();
          await loadAdminData();
        } else {
          alert('Lỗi cộng tiền: ' + (data.message || data.error));
        }
      } catch (err) {
        alert('Lỗi kết nối: ' + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Xác nhận';
      }
    }

    // 4. CHỈNH SỬA SỐ DƯ TRỰC TIẾP (QUICK BALANCE UPDATE)
    async function promptUpdateBalance(num, currentBal) {
      const input = prompt(`💰 Nhập số dư mới (VND) cho tài khoản [${num}]:\n(Hiện tại: ${Number(currentBal).toLocaleString('vi-VN')} VND)`, currentBal);
      if (input === null) return;
      const amountText = String(input).trim();
      const cleanBal = /^\d+$/.test(amountText) || /^\d{1,3}([., ]\d{3})+$/.test(amountText) ? Number(amountText.replace(/[., ]/g, '')) : NaN;
      if (!Number.isSafeInteger(cleanBal) || cleanBal < 0) {
        alert('Số dư nhập vào không hợp lệ!');
        return;
      }

      try {
        const key = getAdminKey();
        const res = await fetch('/api/dispatch', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-key': key
          },
          body: JSON.stringify({
            action: 'update_balance',
            admin_key: key,
            accountNumber: num,
            balance: cleanBal
          })
        });
        const data = await res.json();
        if (data.success) {
          log(`💵 Đã cập nhật số dư tài khoản [${num}] thành ${cleanBal.toLocaleString('vi-VN')} VND`);
          await loadAdminData();
        } else {
          alert('Lỗi cập nhật số dư: ' + (data.message || data.error));
        }
      } catch (err) {
        alert('Lỗi: ' + err.message);
      }
    }

    // 5. MỞ MODAL CHỈNH SỬA TOÀN DIỆN TÀI KHOẢN
    let editingAccNum = null;
    let editingFolderKey = null;

    async function openEditAccountModal(identifier) {
      try {
        const res = await fetch(`/api/dispatch?ts=${Date.now()}`, {
          headers: { 'x-admin-key': getAdminKey() }
        });
        const data = await res.json();
        const accounts = data.accounts || {};

        let acc = accounts[identifier] || null;
        let folderKey = identifier;

        if (!acc) {
          for (const [k, v] of Object.entries(accounts)) {
            const stk = String(v.accountNumber || v.STK || v.stk || '').trim();
            const tk = String(v.username || v.TK || '').trim().toLowerCase();
            if (stk === String(identifier).trim() || tk === String(identifier).trim().toLowerCase() || k.toLowerCase() === String(identifier).trim().toLowerCase()) {
              acc = v;
              folderKey = k;
              break;
            }
          }
        }

        if (!acc) {
          alert('Không tìm thấy thông tin tài khoản!');
          return;
        }

        editingAccNum = acc.accountNumber || acc.STK || acc.stk || folderKey;
        editingFolderKey = folderKey;

        document.getElementById('edit-acc-num').textContent = `${editingAccNum} (${folderKey})`;
        document.getElementById('edit-name').value = acc.customerName || acc.accountName || '';
        document.getElementById('edit-phone').value = acc.phone || acc.sdt || editingAccNum;
        document.getElementById('edit-pass').value = acc.MK ?? acc.password ?? '';
        document.getElementById('edit-otp').value = acc.OTP ?? acc.otp ?? '';
        document.getElementById('edit-bal').value = typeof acc.balance === 'number' ? acc.balance : (typeof acc.TIEN === 'number' ? acc.TIEN : 0);
        document.getElementById('edit-tier').value = acc.tier || 'MB Priority Digital';

        document.getElementById('modal-edit-acc').style.display = 'flex';
      } catch (err) {
        alert('Lỗi: ' + err.message);
      }
    }

    function closeEditModal() {
      document.getElementById('modal-edit-acc').style.display = 'none';
      editingAccNum = null;
      editingFolderKey = null;
    }

    async function submitEditAccount() {
      const targetKey = editingFolderKey || editingAccNum;
      if (!targetKey) return;
      const name = document.getElementById('edit-name').value.trim().toUpperCase();
      const phone = document.getElementById('edit-phone').value.trim();
      const pass = document.getElementById('edit-pass').value;
      const otp = document.getElementById('edit-otp').value.trim();
      const bal = Number(document.getElementById('edit-bal').value);
      if (!Number.isSafeInteger(bal) || bal < 0 || !/^\d{6}$/.test(otp)) { alert('Nhập số tiền nguyên không âm và PIN 6 chữ số.'); return; }
      const tier = document.getElementById('edit-tier').value;

      if (!name || !pass) {
        alert('Vui lòng điền họ tên và mật khẩu!');
        return;
      }

      try {
        const key = getAdminKey();
        const res = await fetch('/api/dispatch', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-key': key
          },
          body: JSON.stringify({
            action: 'update_account',
            admin_key: key,
            accountNumber: targetKey,
            customerName: name,
            phone: phone,
            password: pass,
            otp: otp,
            balance: bal,
            tier: tier
          })
        });
        const data = await res.json();
        if (data.success) {
          log(`✏️ Đã cập nhật thông tin tài khoản [${targetKey}] ${name}`);
          closeEditModal();
          await loadAdminData();
        } else {
          alert('Lỗi cập nhật: ' + (data.message || data.error));
        }
      } catch (err) {
        alert('Lỗi: ' + err.message);
      }
    }

    // 6. XÓA TÀI KHOẢN
    async function deleteAccount(num) {
      if (!confirm(`Xác nhận xóa tài khoản [${num}] khỏi hệ thống?`)) return;
      try {
        const key = getAdminKey();
        const res = await fetch('/api/dispatch', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-key': key
          },
          body: JSON.stringify({
            action: 'delete_account',
            admin_key: key,
            accountNumber: num
          })
        });
        const result = await res.json();
        if (!res.ok || !result.success) throw new Error(result.message || result.error || 'Không xóa được tài khoản');
        log(`Đã xóa tài khoản [${num}] khỏi Firebase.`);
        await loadAdminData();
      } catch (err) {
        alert('Lỗi xóa: ' + err.message);
      }
    }

    window.addEventListener('DOMContentLoaded', () => {
      if (checkAdminAuth()) {
        loadAdminData();
      }
      setInterval(() => {
        if (checkAdminAuth() && !document.querySelector('.recipient-form:focus-within') && !Array.from(document.querySelectorAll('.recipient-form input')).some(input => input.value)) {
          loadAdminData(true);
        }
      }, 5000);
    });
