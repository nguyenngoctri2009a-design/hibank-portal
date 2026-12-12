function refreshBankModeFields(){for(const field of document.querySelectorAll('[data-mode-field]')){const select=field.querySelector('select'),vcb=select.value==='vcb';field.querySelector('.mode-icon-mb').hidden=vcb;field.querySelector('.mode-icon-vcb').hidden=!vcb;}}
function activateWorkspaceTab(workspace, key, focus = false) {
  const buttons = Array.from(workspace.querySelectorAll('[role="tab"]'));
  const selected = buttons.find(button => button.dataset.tab === key) || buttons[0];
  if (!selected) return;
  for (const button of buttons) { const active = button === selected; button.setAttribute('aria-selected', String(active)); button.tabIndex = active ? 0 : -1; }
  for (const panel of workspace.querySelectorAll('[data-tab-panel]')) panel.hidden = panel.dataset.tabPanel !== selected.dataset.tab;
  workspace.dataset.activeTab = selected.dataset.tab;
  const title = workspace.querySelector('#page-title'); if (title) title.textContent = selected.textContent;
  window.scrollTo(0, 0);
  if (focus) selected.focus();
}
window.addEventListener('DOMContentLoaded', () => {
  refreshBankModeFields();
  for(const select of document.querySelectorAll('[data-mode-field] select'))select.addEventListener('change',refreshBankModeFields);
  for (const workspace of document.querySelectorAll('.workspace')) {
    for (const button of workspace.querySelectorAll('[data-tab]')) {
      button.addEventListener('click', () => activateWorkspaceTab(workspace, button.dataset.tab));
      button.addEventListener('keydown', event => {
        const buttons = Array.from(workspace.querySelectorAll('[role="tab"]')); const index = buttons.indexOf(button);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : ['ArrowRight','ArrowDown'].includes(event.key) ? (index + 1) % buttons.length : ['ArrowLeft','ArrowUp'].includes(event.key) ? (index + buttons.length - 1) % buttons.length : -1;
        if (next >= 0) { event.preventDefault(); activateWorkspaceTab(workspace, buttons[next].dataset.tab, true); }
      });
    }
    for (const button of workspace.querySelectorAll('[data-switch-tab]')) button.addEventListener('click', () => activateWorkspaceTab(workspace, button.dataset.switchTab));
  }
  const actions = document.documentElement.dataset.app === 'admin'
    ? { lockAdmin, loadAdminData }
    : { memberLogout, loadUserAccount, showMyVietQR, closeVietQRModal, copyMyStk };
  for (const button of document.querySelectorAll('[data-action]')) button.addEventListener('click', () => actions[button.dataset.action]?.());
  for (const button of document.querySelectorAll('[data-deposit-amount]')) button.addEventListener('click', () => setDepositAmount(Number(button.dataset.depositAmount)));
  if (typeof updateDepositPreview === 'function') document.getElementById('deposit-amount')?.addEventListener('input', updateDepositPreview);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') { if (typeof closeVietQRModal === 'function') closeVietQRModal(); if (typeof closeEditModal === 'function') closeEditModal(); if (typeof closeDepositModal === 'function') closeDepositModal(); }
  });
});
