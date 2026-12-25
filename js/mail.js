/* A mailto link does nothing on a computer with no mail app set up, so the email buttons open a small
   box instead: copy the address, or write in Gmail, Outlook or the mail app. Without scripts the plain link still works. */
(() => {
  const { h } = window.LG, to = 'landengiambalvo@outlook.com';
  const out = (href, text) => h('a', { class: 'btn alt', href, target: '_blank', rel: 'noopener' }, text);
  const copy = h('button', { type: 'button', class: 'btn', onclick: async () => {
    try { await navigator.clipboard.writeText(to); copy.textContent = 'Copied'; }
    catch (e) { getSelection().selectAllChildren(addr); copy.textContent = document.execCommand('copy') ? 'Copied' : 'Press Ctrl+C to copy'; }   // the older way, then leave it selected
    setTimeout(() => { copy.textContent = 'Copy address'; }, 2500);
  } }, 'Copy address');
  const addr = h('p', { class: 'addr' }, to);
  const box = h('dialog', { class: 'mail', 'aria-labelledby': 'mail-title' },
    h('h2', { id: 'mail-title' }, 'Email me'), addr, copy,
    h('p', { class: 'or' }, 'Or start a message in'),
    h('div', { class: 'links' }, out('https://mail.google.com/mail/?view=cm&fs=1&to=' + to, 'Gmail'), out('https://outlook.live.com/mail/0/deeplink/compose?to=' + to, 'Outlook'), h('a', { class: 'btn alt', href: 'mailto:' + to }, 'Mail app')),
    h('button', { type: 'button', class: 'shut', onclick: () => box.close() }, 'Close'));
  box.addEventListener('click', (e) => { if (e.target === box) box.close(); });
  document.body.append(box);
  document.querySelectorAll('[data-mail]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); box.showModal(); }));
})();
