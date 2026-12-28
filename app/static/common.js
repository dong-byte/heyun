'use strict';
const $ = (q, el = document) => el.querySelector(q),
  $$ = (q, el = document) => [...el.querySelectorAll(q)];
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x],
  );
const icon = (name, n = 18) =>
  `<svg class="ico" width="${n}" height="${n}" aria-hidden="true"><use href="/static/icons.svg#${name}"/></svg>`;
const fmt = (x, n = 2) =>
  x == null
    ? '—'
    : Number(x).toLocaleString('zh-CN', { minimumFractionDigits: n, maximumFractionDigits: n });
const yuan = (x) => fmt(x / 100),
  kg = (x) => Number(x / 1000).toLocaleString('zh-CN', { maximumFractionDigits: 3 });
const val = (x, u = '') => (x == null ? '—' : esc(x) + u);
const opt = (v, t, selected) =>
  `<option value="${esc(v)}" ${String(selected) === String(v) ? 'selected' : ''}>${esc(t)}</option>`;
const badge = (t, c = 'green') => `<span class="badge ${c}">${esc(t)}</span>`;
const empty = (t) => `<div class="empty">${icon('package-open', 30)}${esc(t || '暂无记录')}</div>`;
const button = (action, label, ico = '', cls = '', id = '') =>
  `<button type="button" class="btn ${cls}" data-act="${action}" data-id="${esc(id)}">${ico ? icon(ico, 16) : ''}${esc(label)}</button>`;
const link = (to, label, ico = '', cls = '') =>
  `<a href="#${to}" class="btn ${cls}">${ico ? icon(ico, 16) : ''}${label}</a>`;
const onlyWrite = (html) => (canWrite() ? html : '');
const field = (label, name, value = '', type = 'text', attrs = '', unit = '') =>
  `<label><span>${label}</span><div class="inputbox"><input name="${name}" type="${type}" value="${esc(value)}" ${attrs}>${unit ? `<i>${unit}</i>` : ''}</div></label>`;
const num = (l, k, v, u = '', step = '0.01', min = 0, extra = '') =>
  field(l, k, v, 'number', `step="${step}" min="${min}" required ${extra}`, u);
const select = (l, k, opts, attrs = '') =>
  `<label><span>${l}</span><select name="${k}" ${attrs}>${opts}</select></label>`;
const dateInput = (l, n, d) => field(l, n, d, 'date', `required min="2000-01-01" max="${S.today}"`);
const table = (head, rows, cls = '') =>
  `<div class="tablewrap ${cls}"><table><thead><tr>${head.map((t) => `<th>${t}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>${rows.length ? '' : empty()}</div>`;
const tr = (...cols) => `<tr>${cols.map((t) => `<td>${t ?? '—'}</td>`).join('')}</tr>`;
const kv = (l, v) => `<div class="kv"><span>${l}</span><b>${v}</b></div>`;
const titleBar = (title, sub = '', actions = '') =>
  `<div class="pagehead"><div><h1>${title}</h1><p>${sub}</p></div><div class="actions">${actions}</div></div>`;
const panel = (title, content, action = '', cls = '') =>
  `<section class="card ${cls}"><div class="cardhead"><h2>${title}</h2><div class="actions">${action}</div></div>${content}</section>`;
const tabs = (id, items, active) =>
  `<div class="tabs">${Object.entries(items)
    .map(([k, v]) => button(id, v, '', k === active ? 'active' : '', k))
    .join('')}</div>`;
const box = (msg, cls = '') => `<div class="callout ${cls}">${icon('info', 16)}<div>${msg}</div></div>`;
const dat = (d) => new Date(d + 'T00:00:00Z');
function shift(d, n) {
  const t = dat(d);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
const dashboardDate = () => S.today;
const daysAgo = (n) => shift(dashboardDate(), -n),
  product = (id) => S.products.find((p) => p.id === Number(id)),
  label = (p) => [p.name, p.origin, p.spec].join(' · ');
const formData = (el) => Object.fromEntries(new FormData(el));
const admin = () => S.user.role === 'admin',
  canWrite = () => S.user.role !== 'viewer';
const roleNames = { admin: '管理员', staff: '业务员', viewer: '只读用户' },
  kinds = { purchase: '采购入库', sale: '销售出库', loss: '实际报损', expense: '期间费用' };
const tagKind = (k) =>
  badge(kinds[k], { purchase: 'blue', sale: 'green', loss: 'red', expense: 'amber' }[k]);
const S = {},
  actions = {},
  pages = {},
  dialog = $('#dialog');
const content = (html) => {
  $('#main').innerHTML = html;
};
const warnList = () => S.products.filter((p) => p.active && p.qty <= p.threshold);
const productOpts = (id, all = false) =>
  S.products
    .filter((p) => all || p.active)
    .map((p) => opt(p.id, label(p), id))
    .join('');
const nonce = () => crypto.randomUUID();
function makeBusy(el, on) {
  if (el) {
    el.disabled = on;
    el.classList.toggle('busy', on);
  }
}
let timeout;
function toast(msg, err = false) {
  const el = $('#notice');
  if (dialog.open) dialog.appendChild(el);
  else document.body.appendChild(el);
  el.className = err ? 'bad show' : 'show';
  el.textContent = msg;
  clearTimeout(timeout);
  timeout = setTimeout(() => (el.className = ''), 3700);
}
function closeModal() {
  document.body.appendChild($('#notice'));
  dialog.close();
  dialog.innerHTML = '';
}
function modal(title, html, wide = false) {
  document.body.appendChild($('#notice'));
  dialog.className = wide ? 'wide' : '';
  dialog.innerHTML = `<div class="modalhead"><h2>${esc(title)}</h2><button type="button" class="iconbtn" data-act="close" aria-label="关闭">${icon('x', 20)}</button></div><div class="modalbody">${html}</div>`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
function formModal(title, html, fn, submit = '确认保存', wide = false) {
  modal(
    title,
    `<form id="editForm">${html}<div class="formerror" role="alert"></div><footer>${button('close', '取消')}<button class="btn primary" type="submit">${submit}</button></footer></form>`,
    wide,
  );
  const form = $('#editForm');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const err = $('.formerror', form);
    err.textContent = '';
    const el = $('[type=submit]', form);
    makeBusy(el, true);
    try {
      await fn(formData(form), form);
    } catch (ex) {
      err.textContent = ex.message;
      err.scrollIntoView({ block: 'nearest' });
    } finally {
      makeBusy(el, false);
    }
  };
  return form;
}
async function api(path, data, download = false) {
  const options =
    data === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': S.csrf },
          body: JSON.stringify(data),
        };
  const res = await fetch('/api/' + path, options);
  if (!res.ok) {
    let e;
    try {
      e = await res.json();
    } catch {}
    if (res.status === 401) {
      closeModal();
      location.reload();
    }
    throw Error(e?.error || '请求失败，请刷新页面后重试');
  }
  if (!download) return res.json();
  const url = URL.createObjectURL(await res.blob()),
    a = document.createElement('a');
  a.href = url;
  a.download = res.headers.get('Content-Disposition')?.match(/filename="?([^";]+)/)?.[1] || '禾衡.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast('已生成下载文件');
}
async function refresh() {
  Object.assign(S, await api('state'));
}
async function done(message = '已保存') {
  closeModal();
  await refresh();
  await route();
  toast(message);
}
function pager(total, n, elId = 'page') {
  const max = Math.ceil(total / 12);
  return `<div class="pager"><span>共 ${total} 条</span>${max > 1 ? `<div>${button(elId, '上一页', '', 'small', Math.max(1, n - 1))}<b>${n} / ${max}</b>${button(elId, '下一页', '', 'small', Math.min(max, n + 1))}</div>` : ''}</div>`;
}
function bindPages(rows, headers, make, el, cls = '') {
  let n = 1;
  function draw() {
    el.innerHTML =
      table(headers, rows.slice((n - 1) * 12, n * 12).map(make), cls) + pager(rows.length, n, 'subpage');
    $$('[data-act=subpage]', el).forEach(
      (b) =>
        (b.onclick = () => {
          n = Number(b.dataset.id);
          draw();
          el.scrollIntoView({ block: 'nearest' });
        }),
    );
  }
  draw();
}
Object.assign(actions, { close: closeModal, print: () => window.print() });
dialog.addEventListener('cancel', (e) => {
  e.preventDefault();
  closeModal();
});
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!e.target.closest('.profile')) $('.profile')?.removeAttribute('open');
  if (b && actions[b.dataset.act]) {
    try {
      await actions[b.dataset.act](b.dataset.id, b);
    } catch (ex) {
      toast(ex.message, true);
    }
  }
});
