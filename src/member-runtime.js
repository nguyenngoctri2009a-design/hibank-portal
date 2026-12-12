const logBox = document.getElementById('pipeline-log');

    function log(msg, token = currentSession?.token) {
      if (!logBox || !isCurrentSession(token)) return;
      const time = new Date().toLocaleTimeString();
      logBox.textContent = `[${time}] ${msg}\n` + logBox.textContent;
    }

    let currentSession = null;
    let lastBalance = null;
    let profileInFlight = null;
    let portalMode = 'mb';
    try { portalMode = sessionStorage.getItem('portal_mode_v1') === 'vcb' ? 'vcb' : 'mb'; } catch {}
    const tokenStorageKey = () => portalMode === 'vcb' ? 'vcb_member_token_v1' : 'mb_member_token_v1';
    function setPortalMode(mode) { portalMode = mode === 'vcb' ? 'vcb' : 'mb'; try { sessionStorage.setItem('portal_mode_v1',portalMode); } catch {} const field=document.getElementById('login-bank'); if(field)field.value=portalMode; }
    function portalFetch(url,init) { return fetch(typeof url==='string' && url.startsWith('/api/') ? '/portal/'+portalMode+url : url,init); }
    setPortalMode(portalMode);
    function readSavedToken() { try { return sessionStorage.getItem(tokenStorageKey()); } catch { return null; } }
    function saveToken(token) { try { sessionStorage.setItem(tokenStorageKey(), token); } catch { /* Storage disabled: keep the active login in memory. */ } }
    function forgetSavedToken() { try { sessionStorage.removeItem(tokenStorageKey()); } catch {} }
    let qrImportRequest = 0;
    let importedQrAlias = null;
    let historyRequest = 0;
    let historyInFlight = null;
    let historySignature = '';
    let historyCount = 0;
    const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    function authHeaders() { return { Authorization: 'Bearer ' + (currentSession?.token || ''), 'Content-Type': 'application/json' }; }
    function sessionFolder() { return currentSession?._folder || currentSession?.username || currentSession?.TK || ''; }
    function isCurrentSession(token) { return Boolean(token) && token === currentSession?.token; }
    function resetMemberState() {
      currentSession = null;
      qrImportRequest++;
      importedQrAlias = null;
      for (const id of ['rec-qr-file','rec-acc','rec-name','account-code']) { const el = document.getElementById(id); if (el) { el.value = ''; el.disabled = false; } }
      const qrStatus = document.getElementById('rec-qr-status'); if (qrStatus) qrStatus.textContent = '';
      const bankSelect = document.getElementById('rec-bank'); if (bankSelect) { bankSelect.value = 'MB'; bankSelect.disabled = false; }
      for (const id of ['btn-save-rec','btn-rec-qr']) { const el=document.getElementById(id); if(el)el.disabled=false; }
      profileInFlight = null;
      lastBalance = null;
      if (logBox) logBox.textContent = '';
      const codeResult=document.getElementById('account-code-result');if(codeResult)codeResult.textContent='';
      historyRequest++;
      historyInFlight = null;
      historySignature = '';
      historyCount = 0;
      document.getElementById('transactions-list').replaceChildren();
      document.getElementById('transactions-status').textContent = '';
      document.getElementById('recipients-tbody').innerHTML = '';
      document.getElementById('test-result-display').textContent = '';
      document.getElementById('btn-test-lookup').disabled = false;
    }

    // =========================================================================
    // 1. QUẢN LÝ ĐĂNG NHẬP THÀNH VIÊN
    // =========================================================================
    async function checkSession() {
      // Discard legacy profile caches; restore only a token validated by the API.
      localStorage.removeItem('mb_member_session');
      resetMemberState();
      showLoginView();
      const token = readSavedToken();
      if (!token) return;
      currentSession = { token };
      const valid = await loadUserAccount(true);
      if (!isCurrentSession(token)) return;
      if (valid) {
        showPortalView(false);
      } else {
        // A network outage must not erase the saved token or show cached balances.
        resetMemberState();
        const error = document.getElementById('login-error');
        error.textContent = 'Chưa kết nối được máy chủ để khôi phục phiên. Tải lại để thử lại.';
        error.style.display = 'block';
      }
    }

    function showLoginView() {
      closeMemberAuth(false);
      document.getElementById('login-view').style.display = 'flex';
      document.getElementById('portal-view').style.display = 'none';
    }

    function showPortalView(refreshProfile = true) {
      closeMemberAuth(false);
      document.getElementById('login-view').style.display = 'none';
      document.getElementById('portal-view').style.display = 'flex';
      if (refreshProfile) loadUserAccount();
      refreshActivationState();
      if (currentSession?.activated === true) { loadRecipientsList(); loadTransactions(); }
    }

    function memberLogout() {
      forgetSavedToken();
      localStorage.removeItem('mb_member_session');
      resetMemberState();
      showLoginView();
    }

    // XỬ LÝ SUBMIT FORM ĐĂNG NHẬP
    document.getElementById('member-login-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      setPortalMode(document.getElementById('login-bank').value);
      const user = document.getElementById('login-user').value.trim();
      const pass = document.getElementById('login-pass').value;
      const errBox = document.getElementById('login-error');
      const btn = document.getElementById('btn-login-submit');

      resetMemberState();
      forgetSavedToken();
      localStorage.removeItem('mb_member_session');
      document.getElementById('portal-view').style.display = 'none';
      errBox.style.display = 'none';
      btn.disabled = true;
      btn.textContent = 'Đang xác thực đăng nhập...';

      try {
        const res = await portalFetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: user,
            password: pass
          })
        });
        const data = await res.json();

        const token = data.token || data.user?.token;
        if (res.ok && data.success === true && data.user && typeof token === 'string' && token) {
          currentSession = { ...data.user, token };
          saveToken(token);
          showPortalView();
        } else {
          errBox.textContent = data.message || 'Tài khoản hoặc mật khẩu không chính xác';
          errBox.style.display = 'block';
        }
      } catch (err) {
        errBox.textContent = 'Lỗi kết nối máy chủ: ' + err.message;
        errBox.style.display = 'block';
      } finally {
        btn.disabled = false;
        btn.textContent = 'Đăng nhập';
      }
    });

    // =========================================================================
    // 2. TẢI THÔNG TIN TÀI KHOẢN CÁ NHÂN
    // =========================================================================
    function loadUserAccount(silent = false) {
      const token = currentSession?.token;
      if (!isCurrentSession(token)) return Promise.resolve(false);
      if (profileInFlight?.token === token) return profileInFlight.promise;
      const request = { token, promise: null };
      request.promise = fetchUserAccount(silent).finally(() => {
        if (profileInFlight === request) profileInFlight = null;
      });
      profileInFlight = request;
      return request.promise;
    }

    async function fetchUserAccount(silent = false) {
      const logSession = currentSession?.token;
      if (!isCurrentSession(logSession)) return;
      if (!currentSession) return;
      const uName = sessionFolder();
      const accNum = currentSession.accountNumber || currentSession.stk || currentSession.STK || uName;

      try {
        const response = await portalFetch('/api/app/user-bank-account', { headers: authHeaders(), cache: 'no-store' });
        if (response.status === 401) { if (isCurrentSession(logSession)) memberLogout(); return; }
        if (!response.ok) throw new Error('Không tải được tài khoản');
        const payload = await response.json();
        if (!payload.success || !payload.account) throw new Error(payload.message || 'Không tải được tài khoản');
        const accData = payload.account;
        if (!isCurrentSession(logSession)) return;

        // NẾU TÀI KHOẢN ĐÃ BỊ XÓA TRÊN FIREBASE: ĐĂNG XUẤT NGAY LẬP TỨC!
        if (!accData || (!accData.accountNumber && !accData.stk && !accData.STK && !accData.username && !accData.TK)) {
          memberLogout();
          return;
        }

        const name = (accData.customerName || accData.accountName || accData.TK || accData.username || 'THÀNH VIÊN MB').toUpperCase();
        const num = accData.accountNumber || accData.stk || accData.STK || accNum;
        const bal = typeof accData.balance === 'number' ? accData.balance : (typeof accData.TIEN === 'number' ? accData.TIEN : 0);
        const tier = accData.tier || currentSession.tier || 'Priority Digital';
        const phone = accData.phone || accData.sdt || currentSession.phone || num;
        const otp = accData.pin || accData.otp || accData.OTP || currentSession.pin || '—';

        if (!isCurrentSession(logSession)) return;
        currentSession = { ...currentSession, ...accData };
        // Cập nhật giao diện
        document.getElementById('user-greeting-name').textContent = name;
        document.getElementById('user-greeting-acc').textContent = num;
        document.getElementById('user-greeting-phone').textContent = phone;
        document.getElementById('user-greeting-otp').textContent = otp;
        refreshActivationState();

        document.getElementById('stat-name').textContent = name;
        document.getElementById('stat-acc').textContent = num;
        document.getElementById('stat-bal').textContent = Number(bal).toLocaleString('vi-VN') + ' VND';
        document.getElementById('stat-tier').textContent = tier;

        if (lastBalance !== null && lastBalance !== bal) {
          log(`⚡ Phát hiện giao dịch từ App MB! Số dư vừa cập nhật: ${lastBalance.toLocaleString('vi-VN')} đ ➔ ${Number(bal).toLocaleString('vi-VN')} đ`, logSession);
        }
        lastBalance = bal;
        const syncStatus = document.getElementById('account-sync-status');
        if (syncStatus) syncStatus.textContent = 'Đã đồng bộ từ máy chủ lúc ' + new Date().toLocaleTimeString('vi-VN') + ' · Tài khoản ' + num;

        if (!silent) {
          log(`Đã đồng bộ tài khoản: [${num}] ${name} | Số dư khả dụng: ${Number(bal).toLocaleString('vi-VN')} VND`, logSession);
        }
        return true;
      } catch (err) {
        if (!isCurrentSession(logSession)) return;
        const syncStatus = document.getElementById('account-sync-status');
        if (syncStatus) syncStatus.textContent = 'Chưa đồng bộ được với máy chủ. Bấm Làm mới để thử lại.';
        if (!silent) log(`Lỗi tải dữ liệu tài khoản: ${err.message}`, logSession);
        return false;
      }
    }

    // =========================================================================
    // 3. QUẢN LÝ DANH BẠ NGƯỜI THỤ HƯỞNG (ĐÚNG 1 NÚT BẤM)
    // =========================================================================
    async function loadTransactions() {
      const token = currentSession?.token;
      if (!isCurrentSession(token)) return;
      if (historyInFlight === token) return;
      historyInFlight = token;
      const request = ++historyRequest;
      const status = document.getElementById('transactions-status');
      const list = document.getElementById('transactions-list');
      try {
        const response = await portalFetch('/api/app/transactions', { headers: authHeaders(), cache: 'no-store' });
        const data = await response.json();
        if (!isCurrentSession(token) || request !== historyRequest) return;
        if (response.status === 401) { memberLogout(); return; }
        if (!response.ok || !data.success) throw new Error(data.message || 'Không tải được biến động');
        const records = Array.isArray(data.transactions) ? data.transactions : [];
        const signature = JSON.stringify(records);
        if (signature === historySignature) {
          status.textContent = historyCount ? historyCount + ' giao dịch' : 'Chưa có giao dịch được ghi nhận.';
          return;
        }
        list.replaceChildren();
        const seen = new Set();
        for (const item of records) {
          if (seen.has(item.id)) continue;
          seen.add(item.id);
          const card = document.createElement('article'); card.className = 'transaction-item';
          const heading = document.createElement('div'); heading.className = 'transaction-heading';
          const title = document.createElement('h3');
          title.textContent = String(item.id).startsWith('TXN-INIT-') ? 'Khởi tạo số dư' : item.type === 'OUT' ? 'Chuyển đi' : item.type === 'IN' ? 'Nhận vào' : 'Giao dịch';
          const amount = document.createElement('span'); amount.className = 'transaction-amount';
          amount.style.color = item.type === 'OUT' ? '#dc2626' : item.type === 'IN' ? '#047857' : '#334155';
          amount.textContent = (item.type === 'OUT' ? '−' : item.type === 'IN' ? '+' : '') + Math.abs(Number(item.amount)).toLocaleString('vi-VN') + ' VND';
          heading.append(title, amount); card.append(heading);
          if (item.counterparty_name || item.counterparty_account) {
            const party = document.createElement('p'); party.textContent = [item.counterparty_name, item.counterparty_bank, item.counterparty_account].filter(Boolean).join(' · '); card.append(party);
          }
          if (item.description) { const note = document.createElement('p'); note.textContent = item.description; card.append(note); }
          const meta = document.createElement('div'); meta.className = 'transaction-meta';
          const date = document.createElement('span'); const parsedDate = new Date(item.createdAt || '');
          date.textContent = Number.isNaN(parsedDate.getTime()) ? 'Chưa có thời gian ghi nhận' : parsedDate.toLocaleString('vi-VN');
          const balance = document.createElement('span');
          balance.textContent = item.balance === null || item.balance === undefined ? '' : 'Số dư sau GD: ' + Number(item.balance).toLocaleString('vi-VN') + ' VND';
          meta.append(date, balance); card.append(meta); list.append(card);
        }
        historySignature = signature;
        historyCount = seen.size;
        status.textContent = seen.size ? seen.size + ' giao dịch' : 'Chưa có giao dịch được ghi nhận.';
      } catch (error) {
        if (!isCurrentSession(token) || request !== historyRequest) return;
        status.textContent = 'Không tải được biến động. Bấm Làm mới để thử lại.';
      } finally {
        if (historyInFlight === token) historyInFlight = null;
      }
    }

    async function loadRecipientsList() {
      const logSession = currentSession?.token;
      if (!isCurrentSession(logSession)) return;
      const tbody = document.getElementById('recipients-tbody');
      if (!tbody) return;
      try {
        const uName = sessionFolder();
        if (!uName) return;
        const userRecRes = await portalFetch('/api/app/recipients', { headers: authHeaders(), cache: 'no-store' });
        if (!userRecRes.ok) throw new Error('Không tải được danh bạ riêng');
        const allRecs = (await userRecRes.json()).recipients || {};
        if (!isCurrentSession(logSession)) return;

        const entries = Object.entries(allRecs);
        if (entries.length === 0) {
          tbody.innerHTML = `
            <tr>
              <td colspan="5" style="text-align: center; color: var(--t1-text-muted); padding: 24px;">
                Chưa có người nhận nào được lưu trên Firebase. Điền STK và bấm nút bên trên để thêm!
              </td>
            </tr>
          `;
          return;
        }

        const rendered = new Set();
        let rows = '';
        let index = 1;

        for (const [key, item] of entries) {
          const bank = resolvePortalBank(item?.bankCode || 'MB')?.code;
          if (!item || !/^\d+$/.test(String(item.accountNumber)) || !bank) continue;
          const uniqueId = `${bank}_${item.accountNumber}`;
          if (rendered.has(uniqueId)) continue;
          rendered.add(uniqueId);

          const bankLabel = PORTAL_BANKS.find(entry => entry.code === bank)?.shortName || bank;
          const acc = item.accountNumber;
          const name = (item.customerName || item.accountName || 'CHƯA ĐẶT TÊN').toUpperCase();

          rows += `
            <tr>
              <td style="font-weight: 750; color: #64748b;">#${index++}</td>
              <td><span class="t1-pill t1-pill-bank">${escapeHtml(bankLabel)}</span></td>
              <td style="font-family: monospace; font-weight: 700; color: #0284c7; font-size: 14px;">${acc}</td>
              <td style="font-weight: 800; color: #0f172a;">${escapeHtml(name)}</td>
              <td style="text-align: center;">
                <button type="button" class="t1-btn t1-btn-secondary" onclick="lookupSavedRecipient('${acc}', '${bank}')">Tra cứu</button>
                <button type="button" class="t1-btn t1-btn-danger" onclick="deleteRecipient('${acc}', '${bank}')">
                  Xóa
                </button>
              </td>
            </tr>
          `;
        }

        tbody.innerHTML = rows || `
          <tr>
            <td colspan="5" style="text-align: center; color: var(--t1-text-muted); padding: 24px;">
              Chưa có người nhận nào.
            </td>
          </tr>
        `;
      } catch (err) {
        if (!isCurrentSession(logSession)) return;
        tbody.innerHTML = `
          <tr>
            <td colspan="5" style="text-align: center; color: #dc2626; padding: 24px;">
              Lỗi tải danh bạ: ${err.message}
            </td>
          </tr>
        `;
      }
    }


    async function importRecipientQR(file) {
      const token = currentSession?.token;
      if (!file || !isCurrentSession(token)) return;
      const request = ++qrImportRequest;
      importedQrAlias = null;
      const status = document.getElementById('rec-qr-status');
      const fileInput = document.getElementById('rec-qr-file');
      const fields = ['rec-bank','rec-acc','rec-name','btn-save-rec','btn-rec-qr'].map(id=>document.getElementById(id));
      fields.forEach(el=>{el.disabled=true;}); fileInput.disabled=true;
      document.getElementById('rec-acc').value=''; document.getElementById('rec-name').value='';
      status.textContent='Đang đọc ảnh QR…';
      try {
        if (!window.PortalQR) throw new Error('Chưa tải được bộ đọc QR. Tải lại trang để thử lại.');
        const decoded = await window.PortalQR.readImage(file, message => { if(isCurrentSession(token) && request===qrImportRequest)status.textContent=message; });
        if (!isCurrentSession(token) || request !== qrImportRequest) return;
        document.getElementById('rec-bank').value=decoded.bank.code;
        document.getElementById('rec-acc').value=decoded.accountNumber;
        document.getElementById('rec-name').value=decoded.nameHint || '';
        if(decoded.qrAlias)importedQrAlias={token,bank:decoded.bank.code,alias:decoded.qrAlias};
        if(!decoded.accountNumber){status.textContent='Đã nhận diện QR MB. Không đọc chắc chắn được STK trên ảnh; nhập STK và tên phía trên QR rồi bấm Lưu người nhận để liên kết.';return;}
        status.textContent='Đã đọc ngân hàng và STK. Đang đối chiếu danh bạ…';
        let found=false;
        try {
          const response=await portalFetch('/api/app/find_bank?account_number='+encodeURIComponent(decoded.accountNumber)+'&bank_code='+encodeURIComponent(decoded.bank.code), {headers:authHeaders(),cache:'no-store',signal:AbortSignal.timeout(8000)});
          const data=await response.json();
          if (!isCurrentSession(token) || request !== qrImportRequest) return;
          if(response.status===401){memberLogout();return;}
          if(response.ok && data.success && (data.account_name || data.customerName)) {
            document.getElementById('rec-name').value=data.account_name || data.customerName; found=true;
          }
        } catch { /* A QR may contain a name hint even when lookup is unavailable. */ }
        if (!isCurrentSession(token) || request !== qrImportRequest) return;
        status.textContent=decoded.qrAlias ? 'Đã đọc QR MB và phần chữ trên ảnh. Kiểm tra STK, tên rồi bấm Lưu người nhận để liên kết mã QR.' : found ? 'Đã điền ngân hàng, STK và tên trong danh bạ của bạn. Kiểm tra rồi bấm Lưu người nhận.' : decoded.nameHint ? 'Đã điền tên ghi trong QR. Hãy kiểm tra tên, ngân hàng và STK rồi bấm Lưu người nhận.' : 'Đã điền ngân hàng và STK. QR không chứa tên; nhập tên người nhận rồi bấm Lưu người nhận.';

      } catch(error) {
        if(isCurrentSession(token) && request===qrImportRequest)status.textContent=error.message || 'Không đọc được ảnh QR.';
      } finally {
        if(request===qrImportRequest) {fields.forEach(el=>{el.disabled=false;});fileInput.disabled=false;fileInput.value='';if(document.getElementById('rec-acc').value && !document.getElementById('rec-name').value)document.getElementById('rec-name').focus?.();}
      }
    }

    async function saveRecipient() {
      const logSession = currentSession?.token;
      if (!isCurrentSession(logSession)) return;
      const bank = document.getElementById('rec-bank').value;
      const acc = document.getElementById('rec-acc').value.trim();
      const name = document.getElementById('rec-name').value.trim().toUpperCase();

      if (!acc) {
        alert('Vui lòng nhập số tài khoản hoặc số điện thoại người nhận!');
        return;
      }
      if (!name) {
        alert('Vui lòng nhập họ và tên người nhận!');
        return;
      }

      const cleanAcc = acc;
      if (!/^\d+$/.test(cleanAcc)) { alert('STK chỉ được gồm chữ số.'); return; }
      const payload = {
        accountNumber: cleanAcc,
        bankCode: bank,
        customerName: name,
        accountName: name,
        updatedAt: new Date().toISOString()
      };

      if(importedQrAlias?.token===logSession && importedQrAlias.bank===bank)payload.qrAlias=importedQrAlias.alias;
      const btn = document.getElementById('btn-save-rec');
      btn.disabled = true;
      btn.textContent = 'Đang lưu…';

      try {
        const uName = sessionFolder();
        if (!uName) return;
        const response = await portalFetch('/api/app/recipients', {
          method: 'PUT', headers: authHeaders(), body: JSON.stringify(payload)
        });
        if (!isCurrentSession(logSession)) return;
        const saved = await response.json();
        if (!response.ok || !saved.success) throw new Error(saved.message || 'Không lưu được STK cho acc này');

        log(`✅ Đã lưu danh bạ: [${bank}] ${cleanAcc} ➔ ${name}. App MB Bank sẽ nhận diện ngay!`, logSession);
        alert(`Đã lưu STK riêng cho acc ${uName}:\n${bank} · ${cleanAcc} · ${name}`);
        await loadRecipientsList();
        await testLookup();
      } catch (err) {
        if (!isCurrentSession(logSession)) return;
        log(`❌ Lỗi lưu Firebase: ${err.message}`, logSession);
        alert('Lỗi: ' + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Lưu người nhận';
      }
    }

    async function deleteRecipient(acc, bank) {
      const logSession = currentSession?.token;
      if (!isCurrentSession(logSession)) return;
      if (!confirm(`Xác nhận xóa tài khoản [${bank}] ${acc} khỏi danh bạ thụ hưởng trên Firebase?`)) return;
      try {
        const cleanAcc = acc.replace(/\D/g, '');
        const uName = sessionFolder();
        if (!uName) return;
        const response = await portalFetch('/api/app/recipients', {
          method: 'DELETE', headers: authHeaders(), body: JSON.stringify({ accountNumber: cleanAcc, bankCode: bank })
        });
        if (!isCurrentSession(logSession)) return;
        if (!response.ok) throw new Error('Không xóa được STK riêng');
        log(`Đã xóa người nhận [${bank}] ${acc} khỏi Firebase.`, logSession);
        await loadRecipientsList();
      } catch (err) {
        if (!isCurrentSession(logSession)) return;
        alert('Lỗi xóa: ' + err.message);
      }
    }

    function lookupSavedRecipient(accountNumber, bank) {
      document.getElementById('rec-acc').value = accountNumber;
      document.getElementById('rec-bank').value = resolvePortalBank(bank)?.code || '';
      return testLookup();
    }

    async function testLookup() {
      const logSession = currentSession?.token;
      if (!isCurrentSession(logSession)) return;
      const bank = document.getElementById('rec-bank').value;
      const acc = document.getElementById('rec-acc').value.replace(/\s+/g, '');
      const display = document.getElementById('test-result-display');
      if (!/^\d+$/.test(acc)) {
        display.textContent = 'Nhập STK cần tra cứu hoặc bấm Tra cứu cạnh người nhận đã lưu.';
        return;
      }
      const button = document.getElementById('btn-test-lookup');
      button.disabled = true;
      display.textContent = 'Đang tra cứu STK ' + acc + ' trong danh bạ của acc này…';

      try {
        const res = await portalFetch(`/api/app/find_bank?account_number=${acc}&bank_code=${bank}&owner=${encodeURIComponent(sessionFolder())}`, { headers: authHeaders() });
        const data = await res.json();
        if (!isCurrentSession(logSession)) return;
        if (res.status === 401) { memberLogout(); return; }
        if (res.ok && data && data.success) {
          display.textContent = `Kết quả danh bạ riêng: ${data.account_name || data.customerName} [${data.bank_name || bank}]`;
          log(`Tra cứu thử [${bank}] ${acc} ➔ ${data.account_name}`, logSession);
        } else {
          display.textContent = data.message || 'Tài khoản không tồn tại';
          log(`Tra cứu thử [${bank}] ${acc} ➔ Không tồn tại`, logSession);
        }
      } catch (err) {
        if (!isCurrentSession(logSession)) return;
        display.textContent = 'Không tra cứu được. Vui lòng thử lại.';
      } finally {
        if (isCurrentSession(logSession)) button.disabled = false;
      }
    }

    // =========================================================================
    // 4. HIỂN THỊ MÃ VIETQR CÁ NHÂN
    // =========================================================================
    function showMyVietQR() {
      if (!currentSession) return;
      const num = currentSession.accountNumber || currentSession.stk || currentSession.username || '';
      const name = (currentSession.customerName || currentSession.accountName || currentSession.TK || '').toUpperCase();

      document.getElementById('qr-acc-num').textContent = num;
      document.getElementById('qr-acc-name').textContent = name;

      // Sinh mã QR nhận tiền chuẩn MB Bank Napas 247
      if (!window.PortalQR) { alert('Chưa tải được bộ tạo QR. Tải lại trang để thử lại.'); return; }
      const qrData = window.PortalQR.createVietQR(portalMode.toUpperCase(), num, name);
      const qrImg = `https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=4&data=${encodeURIComponent(qrData)}`;

      const imgEl = document.getElementById('qr-image-display');
      if (imgEl) imgEl.src = qrImg;

      document.getElementById('modal-vietqr').style.display = 'flex';
      log(`📱 Đã mở mã VietQR nhận tiền của tài khoản [${num}] ${name}`);
    }

    function closeVietQRModal() {
      document.getElementById('modal-vietqr').style.display = 'none';
    }

    function copyMyStk() {
      if (!currentSession) return;
      const num = currentSession.accountNumber || currentSession.stk || currentSession.username || '';
      navigator.clipboard.writeText(num).then(() => {
        alert(`✅ Đã sao chép số tài khoản MB: ${num}`);
      });
    }

    document.getElementById('btn-rec-qr')?.addEventListener('click', () => document.getElementById('rec-qr-file').click());
    document.getElementById('rec-qr-file')?.addEventListener('change', e => importRecipientQR(e.target.files?.[0]));
    document.getElementById('btn-save-rec')?.addEventListener('click', saveRecipient);
    document.getElementById('btn-refresh-transactions')?.addEventListener('click', loadTransactions);
    document.getElementById('btn-refresh-rec')?.addEventListener('click', loadRecipientsList);
    document.getElementById('btn-test-lookup')?.addEventListener('click', testLookup);

    window.addEventListener('DOMContentLoaded', () => {
      checkSession();

      // Đồng bộ thời gian thực mỗi 2.5 giây
      setInterval(() => {
          if (currentSession) {
          loadUserAccount(true);
          if (currentSession.activated === true) loadTransactions();
        }
      }, 2500);
    });

if(typeof document.querySelectorAll==='function'){
function showAuthView(name) { for(const key of ['login','register','activate']) {const view=document.getElementById('auth-'+key+'-view');if(view)view.hidden=key!==name;}for(const button of document.querySelectorAll('[data-auth-view]'))button.setAttribute('aria-pressed',String(button.dataset.authView===name)); }
for(const button of document.querySelectorAll('[data-auth-view]'))button.addEventListener('click',()=>showAuthView(button.dataset.authView));
showAuthView('login');
async function activationRequest(body) {const response=await fetch('/api/dispatch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await response.json();if(!response.ok||!data.success)throw new Error(data.message||'Không hoàn tất được thao tác');return data;}
document.getElementById('member-register-form')?.addEventListener('submit',async event=>{
 event.preventDefault();const button=document.getElementById('btn-register-submit'),result=document.getElementById('register-result');button.disabled=true;result.textContent='Đang tạo tài khoản...';const value=id=>document.getElementById(id).value,bank=value('reg-bank');
 try{const data=await activationRequest({action:'register',bank,username:value('reg-user'),password:value('reg-pass'),customerName:value('reg-name'),accountNumber:value('reg-acc'),phone:value('reg-phone'),otp:value('reg-otp'),pin:value('reg-pin')});document.getElementById('login-user').value=data.username;setPortalMode(bank);for(const id of ['reg-pass','reg-otp','reg-pin'])document.getElementById(id).value='';showAuthView('login');const message=document.getElementById('login-error');message.textContent='Đã tạo tài khoản. Đăng nhập web rồi nhập code tiền trong tài khoản để kích hoạt app.';message.style.display='block';}catch(error){result.textContent=error.message;}finally{button.disabled=false;}
});
function refreshActivationState(){const active=currentSession?.activated===true;const status=document.getElementById('activation-account-status');if(status)status.textContent=active?'Đã kích hoạt '+portalMode.toUpperCase()+' — có thể đăng nhập app. Bạn có thể nhập code khác để cộng thêm tiền.':'Chưa kích hoạt '+portalMode.toUpperCase()+' — nhập code tiền bên dưới để đăng nhập app.';for(const id of ['tab-recipients','tab-history']){const tab=document.getElementById(id);if(tab)tab.disabled=!active;}for(const button of document.querySelectorAll('[data-switch-tab="recipients"],[data-switch-tab="history"]'))button.disabled=!active;}
document.getElementById('account-code-form')?.addEventListener('submit',async event=>{
 event.preventDefault();const token=currentSession?.token;if(!token)return;const bank=portalMode,button=document.getElementById('btn-account-code'),result=document.getElementById('account-code-result'),input=document.getElementById('account-code');button.disabled=true;result.textContent='Đang kiểm tra code tiền...';
 try{const response=await fetch('/api/dispatch',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({action:'redeem',bank,activationCode:input.value})});const data=await response.json();if(!isCurrentSession(token)||portalMode!==bank)return;if(!response.ok||!data.success)throw new Error(data.message||'Code không hợp lệ');input.value='';result.textContent='Đã cộng '+Number(data.creditedAmount).toLocaleString('vi-VN')+' VND. Tài khoản đã kích hoạt.';await loadUserAccount();if(isCurrentSession(token)){loadRecipientsList();loadTransactions();}}
 catch(error){if(isCurrentSession(token))result.textContent=error.message;}finally{button.disabled=false;}
});

let authReturnFocus=null,authBodyOverflow='';
function syncAuthBank(){const bank=document.getElementById('login-bank')?.value==='vcb'?'vcb':'mb';const badge=document.getElementById('auth-bank-badge');if(badge){const source=typeof document.querySelector==='function'?document.querySelector('.bank-mode-field .mode-icon-'+bank+' .bank-app-icon'):null;const label=document.createElement('span');label.textContent=bank==='vcb'?'Vietcombank':'MB Bank';badge.replaceChildren(...(source?[source.cloneNode(true)]:[]),label);}if(typeof refreshBankModeFields==='function')refreshBankModeFields();}
function openMemberAuth(view='login',bank){const modal=document.getElementById('member-auth-modal');if(!modal)return;authReturnFocus=document.activeElement;if(modal.hidden)authBodyOverflow=document.body.style.overflow;const chosen=bank||(document.getElementById('login-bank').value==='vcb'?'vcb':'mb');document.getElementById('reg-bank').value=chosen;setPortalMode(chosen);showAuthView(view);syncAuthBank();modal.hidden=false;document.body.style.overflow='hidden';modal.querySelector('.auth-sheet').focus();}
function closeMemberAuth(restore=true){const modal=document.getElementById('member-auth-modal');if(!modal||modal.hidden!==false)return;modal.hidden=true;if(document.body)document.body.style.overflow=authBodyOverflow;if(restore&&authReturnFocus?.isConnected)authReturnFocus.focus();}
for(const button of document.querySelectorAll('[data-open-bank]'))button.addEventListener('click',()=>openMemberAuth('register',button.dataset.openBank));
for(const button of document.querySelectorAll('[data-open-auth]'))button.addEventListener('click',()=>openMemberAuth(button.dataset.openAuth));
for(const button of document.querySelectorAll('[data-home-banks]'))button.addEventListener('click',()=>{closeMemberAuth();window.scrollTo({top:0,behavior:'smooth'});});
document.getElementById('close-member-auth')?.addEventListener('click',()=>closeMemberAuth());
document.getElementById('member-auth-modal')?.addEventListener('click',event=>{if(event.target===event.currentTarget)closeMemberAuth();});
for(const id of ['reg-bank','login-bank'])document.getElementById(id)?.addEventListener('change',event=>{const bank=event.target.value;document.getElementById('reg-bank').value=bank;setPortalMode(bank);syncAuthBank();});
if(typeof document.addEventListener==='function')document.addEventListener('keydown',event=>{const modal=document.getElementById('member-auth-modal');if(!modal||modal.hidden)return;if(event.key==='Escape'){event.preventDefault();closeMemberAuth();}if(event.key==='Tab'){const controls=Array.from(modal.querySelectorAll('button,input,select,[tabindex="0"]')).filter(el=>!el.disabled&&el.getClientRects().length);const first=controls[0],last=controls.at(-1);if(event.shiftKey&&(document.activeElement===first||document.activeElement===modal.querySelector('.auth-sheet'))){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}});
syncAuthBank();
}
