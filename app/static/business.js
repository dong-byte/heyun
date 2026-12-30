'use strict';
let ledgerKind = 'all';
function newDoc(kind = 'purchase', pid) {
  const token = nonce();
  let type = kind || 'purchase';
  const form = formModal(
    '新增单据',
    '<div id="types"></div><div id="fields"></div>',
    async (d) => {
      const result = await api('docs', { ...d, token, kind: type });
      if (location.hash === '#ledger') ledgerKind = type;
      await done(result.serial + ' 已过账');
    },
    '确认过账',
  );
  function render() {
    const trade = ['purchase', 'sale'].includes(type),
      buy = type === 'purchase',
      exp = type === 'expense';
    $('#types').innerHTML = tabs('type', kinds, type);
    $$('#types button').forEach(
      (b) =>
        (b.onclick = () => {
          type = b.dataset.id;
          render();
        }),
    );
    const choices = S.parties.filter((p) => p.active && p.kind === (buy ? 'supplier' : 'customer'));
    $('#fields').innerHTML =
      `<div class="grid2">${dateInput('业务日期', 'day', S.today)}${exp ? num('期间费用', 'amount', '', '元', '.01', '.01') : select('商品 / 产地 / 规格', 'product', productOpts(pid), 'required')}
 ${trade ? select(buy ? '供应商' : '客户', 'party', choices.map((p) => opt(p.id, p.name)).join(''), 'required') : ''}${exp ? '' : num('实际净重', 'qty', '', 'kg', '.001', '.001')}${trade ? num(buy ? '采购单价' : '销售单价', 'price', '', '元/kg', '.01', '.01') + num(buy ? '采购附加费' : '销售附加费', 'fee', 0, '元') : ''}</div>
 ${field(exp ? '费用用途' : trade ? '备注（选填）' : '实际报损原因', 'note', '', 'text', `maxlength="160" ${trade ? '' : 'required'}`)}<div id="estimate"></div>${box(exp ? '期间费用直接扣减经营利润，不影响库存。' : buy ? '到仓运输等采购附加费随本次货款计入库存成本。' : type === 'sale' ? '按出库前的移动平均成本结转，销售附加费单独扣减利润。' : '只登记已经发生的损耗。预计损耗请在保本定价中设置。')}`;
    function estimate() {
      if (exp) return;
      const d = formData(form),
        p = product(d.product);
      if (trade && !choices.length) {
        $('#estimate').innerHTML = box(
          '请先到基础资料的往来单位中添加' + (buy ? '供应商' : '客户') + '。',
          'warn',
        );
        return;
      }
      if (!p) {
        $('#estimate').innerHTML = box('请先到基础资料启用或添加商品。', 'warn');
        return;
      }
      const sum = Number(d.qty) * (trade ? Number(d.price) : Number(p.cost));
      $('#estimate').innerHTML =
        `<div class="estimate"><span>可用 ${kg(p.qty)} kg　均价 ${val(p.cost)} 元/kg</span><b>${trade ? '货款' : '估计成本'} ¥ ${fmt(sum)}</b></div>`;
    }
    form.oninput = estimate;
    estimate();
  }
  render();
}
Object.assign(actions, {
  newDoc: (id) => newDoc(id),
  restock: (id) => newDoc('purchase', id),
  docDetail(id) {
    const d = S.docs.find((r) => r.id === +id);
    modal(
      kinds[d.kind] + ' · ' + d.serial,
      `<div class="row">${tagKind(d.kind)} ${badge('手工录入', 'blue')} ${d.reversed_at ? badge('已冲销', 'muted') : badge('已过账')}</div><div class="details">${kv('业务日期', d.day)}${kv('商品', esc(d.product_label) || '—')}${kv('往来单位', esc(d.party_label) || '—')}${kv('实际净重', kg(d.qty) + ' kg')}${kv('每公斤单价', '¥ ' + yuan(d.price))}${kv('货款 / 期间费用', '¥ ' + yuan(d.amount))}${kv('附加费用', '¥ ' + yuan(d.fee))}${kv('本次库存成本', '¥ ' + yuan(d.cost))}${kv('用途与说明', esc(d.note) || '—')}${kv('经办人', esc(d.operator) + '　' + d.posted)}${d.reversed_at ? kv('冲销人', esc(d.reverser) + '　' + d.reversed_at) + kv('冲销原因', esc(d.reason)) : ''}</div>${!d.reversed_at && admin() ? `<footer>${button('undoDoc', '冲销单据', 'rotate-ccw', 'danger', id)}</footer>` : ''}`,
    );
  },
  undoDoc(id) {
    formModal(
      '冲销单据',
      box('保留原单和流水，反向恢复库存与成本。库存业务只能从该商品最新有效单据开始冲销。', 'warn') +
        field('冲销原因', 'reason', '', 'text', 'required maxlength="120"'),
      async (d) => {
        await api('reverse/' + id, d);
        await done('已冲销原单');
      },
      '确认冲销',
    );
  },
  ledgerTab(id) {
    ledgerKind = id;
    ledger();
  },
  exportDocs: () => api('export/docs', { ids: S.filtered.map((r) => r.id) }, true),
  exportStock: () => api('export/stock', {}, true),
});
function ledger() {
  const types = { all: '全部单据', ...kinds };
  content(
    titleBar(
      '购销台账',
      '单击单号可查看成本快照、经办人及冲销记录。',
      button('exportDocs', '导出 CSV', 'download') +
        onlyWrite(
          button('newDoc', '新增单据', 'plus', 'primary', ledgerKind === 'all' ? 'purchase' : ledgerKind),
        ),
    ) +
      `<section class="card data">${tabs('ledgerTab', types, ledgerKind)}<div class="filters"><div class="search">${icon('search')}<input placeholder="搜索单号、商品、单位或备注" id="keyword"></div><input type="date" id="from" aria-label="开始日期"><span>至</span><input type="date" id="to" aria-label="结束日期"><select aria-label="单据状态" id="status">${opt('all', '全部状态') + opt('valid', '已过账') + opt('void', '已冲销')}</select>${button('clearFilter', '重置', '', 'text')}</div><div id="docList"></div></section>`,
  );
  function filter() {
    const q = $('#keyword').value.trim().toLowerCase(),
      a = $('#from').value,
      b = $('#to').value,
      s = $('#status').value;
    S.filtered = S.docs.filter(
      (d) =>
        (ledgerKind === 'all' || d.kind === ledgerKind) &&
        (!a || d.day >= a) &&
        (!b || d.day <= b) &&
        (s === 'all' || !!d.reversed_at === (s === 'void')) &&
        [d.serial, d.product_label, d.party_label, d.note].join(' ').toLowerCase().includes(q),
    );
    bindPages(
      S.filtered,
      ['单据编号', '业务日期', '业务类型', '商品 / 用途', '往来单位', '净重 kg', '金额 (元)', '状态'],
      (d) =>
        tr(
          button('docDetail', d.serial, '', 'text', d.id),
          d.day,
          tagKind(d.kind),
          esc(product(d.product)?.name || d.note),
          esc(d.party_label) || '—',
          d.qty ? kg(d.qty) : '—',
          yuan(d.amount || d.cost),
          d.reversed_at ? badge('已冲销', 'muted') : badge('已过账'),
        ),
      $('#docList'),
    );
  }
  $$('.filters input,.filters select').forEach((el) => (el.oninput = filter));
  actions.clearFilter = ledger;
  filter();
}
function stock() {
  const ps = S.products,
    active = ps.filter((p) => p.active),
    warnings = warnList();
  const total = (k) => ps.reduce((a, p) => a + p[k], 0);
  content(
    titleBar(
      '库存管理',
      '单仓净重核算，点击「流水」逐笔核对数量与金额。',
      button('exportStock', '导出 CSV', 'download') +
        onlyWrite(button('newDoc', '采购入库', 'plus', 'primary', 'purchase')),
    ) +
      `<div class="metrics">${stat('在用商品', active.length + ' 种') + stat('库存总量', kg(total('qty')) + ' kg') + stat('结存金额', '¥ ' + yuan(total('amount'))) + stat('低库存预警', warnings.length + ' 种', 'orange')}</div>` +
      panel(
        '库存余额',
        table(
          ['商品', '规格 / 产地', '净重 kg', '均价 (元/kg)', '结存 (元)', '预警线 kg', '状态', '操作'],
          ps.map((p) =>
            tr(
              foodName(p),
              esc(p.spec + ' · ' + p.origin),
              kg(p.qty),
              val(p.cost),
              yuan(p.amount),
              kg(p.threshold),
              !p.consistent
                ? badge('账账异常', 'red')
                : !p.active
                  ? badge('已停用', 'muted')
                  : p.qty <= p.threshold
                    ? badge('库存偏低', 'amber')
                    : badge('正常'),
              `<div class="row">${button('events', '流水', '', 'text', p.id)}${p.active ? link('pricing/' + p.id, '定价', '', 'text') : ''}${p.active ? onlyWrite(button('restock', '补货', '', 'text', p.id)) : ''}</div>`,
            ),
          ),
        ),
        ps.every((p) => p.consistent) ? badge('余额与流水相符') : badge('请核对异常流水', 'red'),
        'data',
      ),
  );
}
const foodName = (p) =>
  `<div class="row"><span class="food">${produce(p.name)}</span><b>${esc(p.name)}</b></div>`;
const stat = (l, v, c = '') =>
  `<div class="card stat"><span>${l}</span><strong class="${c}">${v}</strong></div>`;
actions.events = async (id) => {
  const list = await api('events/' + id);
  modal(
    product(id).name + ' · 库存事件',
    box('事件按记账顺序倒排。数量以公斤、金额以元表示，负数代表出库或反向冲销。') +
      '<div id="eventList"></div>',
    true,
  );
  bindPages(
    list,
    ['记账时间', '业务 / 原单', '数量变动', '成本变动', '结存 kg', '结存金额'],
    (e) =>
      tr(
        e.ts,
        (e.reversal ? '冲销 · ' : '') + kinds[e.kind] + ' #' + e.document,
        kg(e.delta_qty),
        yuan(e.delta_amount),
        kg(e.after_qty),
        yuan(e.after_amount),
      ),
    $('#eventList'),
  );
};
let masterTab = 'products';
function master() {
  const pro = masterTab === 'products',
    items = pro ? S.products : S.parties;
  content(
    titleBar(
      '基础资料',
      '按品名、产地和规格建档。停用的资料保留历史记录。',
      onlyWrite(button('editMaster', pro ? '新增商品' : '新增单位', 'plus', 'primary')),
    ) +
      `<section class="card data">${tabs('masterTab', { products: '商品档案', parties: '往来单位' }, masterTab)}${table(
        pro
          ? ['商品', '分类', '产地', '规格', '预警线 kg', '状态', '操作']
          : ['名称', '类型', '联系方式', '状态', '操作'],
        items.map((p) =>
          tr(
            ...(pro
              ? [foodName(p), esc(p.category), esc(p.origin), esc(p.spec), kg(p.threshold)]
              : [
                  esc(p.name),
                  badge(
                    p.kind === 'supplier' ? '供应商' : '客户',
                    p.kind === 'supplier' ? 'blue' : 'green',
                  ),
                  esc(p.contact) || '—',
                ]),
            p.active ? badge('在用') : badge('已停用', 'muted'),
            `<div class="row">${onlyWrite(button('editMaster', '编辑', '', 'text', p.id))}${admin() ? button('toggleMaster', p.active ? '停用' : '启用', '', 'text muted', p.id) : ''}${!canWrite() ? '—' : ''}</div>`,
          ),
        ),
      )}</section>`,
  );
}
actions.masterTab = (id) => {
  masterTab = id;
  master();
};
actions.editMaster = (id) => {
  const pro = masterTab === 'products',
    p = (pro ? S.products : S.parties).find((p) => p.id === +id) || {};
  const req = 'required maxlength="40"';
  formModal(
    (id ? '编辑' : '新增') + (pro ? '商品' : '往来单位'),
    `<div class="grid2">${field(pro ? '品名' : '单位名称', 'name', p.name, 'text', req)}${pro ? field('分类', 'category', p.category, 'text', req) + field('产地', 'origin', p.origin, 'text', req) + field('等级 / 规格', 'spec', p.spec, 'text', req) + num('预警线', 'threshold', p.threshold / 1000 || 0, 'kg', '.001') : select('类型', 'kind', opt('supplier', '供应商', p.kind) + opt('customer', '客户', p.kind), id ? 'disabled' : '') + field('联系方式（选填）', 'contact', p.contact)}</div>`,
    async (d) => {
      await api('maintain/' + masterTab, { kind: p.kind, ...d, id });
      await done();
    },
  );
};
actions.toggleMaster = (id) =>
  formModal(
    '更改启用状态',
    box('停用后无法再用于新单据，已有业务可继续查询。'),
    async () => {
      await api(`toggle/${masterTab}/${id}`, {});
      await done();
    },
    '确认更改',
  );
let periodStart, periodEnd;
async function reports() {
  periodStart ??= daysAgo(29);
  periodEnd ??= dashboardDate();
  const r = await api(`report?start=${periodStart}&end=${periodEnd}`);
  const t = r.totals;
  content(
    titleBar(
      '经营报表',
      '上方四项为通用购销账，下方汇总粮油及通用业务。按有效单据的业务日期核算。',
      button('exportReport', '导出 CSV', 'download') + button('print', '打印报表', 'printer', 'primary'),
    ) +
      `<form id="period" class="filters">${dateInput('起始日期', 'start', periodStart)}${dateInput('结束日期', 'end', periodEnd)}<button class="btn primary">查询</button></form><div class="metrics">${stat('销售收入', '¥ ' + yuan(t.revenue)) + stat('销售成本', '¥ ' + yuan(t.cost)) + stat('费用与损耗', '¥ ' + yuan(t.loss + t.fees + t.expense)) + stat('经营利润', '¥ ' + yuan(t.profit), t.profit < 0 ? 'neg' : 'pos')}</div>` +
      panel(
        '两账收益汇总',
        table(
          ['业务', '净销售额', '已售成本', '费用与报损', '经营利润'],
          [
            tr(
              '通用购销',
              yuan(t.revenue),
              yuan(t.cost),
              yuan(t.loss + t.fees + t.expense),
              cash(t.profit),
            ),
            tr(
              '粮油业务',
              yuan(r.peanuts.revenue),
              yuan(r.peanuts.cogs),
              yuan(r.peanuts.expense),
              cash(r.peanuts.profit),
            ),
            tr(
              '<b>合计</b>',
              yuan(t.revenue + r.peanuts.revenue),
              yuan(t.cost + r.peanuts.cogs),
              yuan(t.loss + t.fees + t.expense + r.peanuts.expense),
              cash(t.profit + r.peanuts.profit),
            ),
          ],
        ),
        link('nutProfit', '余货保本', 'chart-line', 'small'),
      ) +
      panel(
        '通用商品经营明细',
        table(
          [
            '商品 / 产地 / 规格',
            '销量 kg',
            '采购含费',
            '销售收入',
            '销售成本',
            '销售费',
            '损耗成本',
            '单品结余',
          ],
          Object.entries(r.products).map(([l, p]) =>
            tr(
              esc(l),
              kg(p.qty),
              ...['purchase', 'revenue', 'cost', 'fees', 'loss', 'profit'].map((k) => yuan(p[k])),
            ),
          ),
        ),
        '单位 / 元',
        'data',
      ) +
      panel(
        '利润核对',
        `<div class="details">${kv('销售收入 − 销售成本', yuan(t.revenue - t.cost)) + kv('减 · 销售附加费', yuan(t.fees)) + kv('减 · 实际报损成本', yuan(t.loss)) + kv('减 · 期间费用', yuan(t.expense)) + kv('经营利润', '¥ ' + yuan(t.profit))}</div>`,
      ) +
      box('采购附加费已计入存货，随出库结转。期间费用仅从合计中扣除一次，试算方案不参与报表。'),
  );
  $('#period').onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(e.target);
    if (d.start > d.end) return toast('开始日期不能晚于结束日期', true);
    periodStart = d.start;
    periodEnd = d.end;
    await reports();
  };
}
actions.exportReport = () => api(`export/report?start=${periodStart}&end=${periodEnd}`, {}, true);
let sysTab = 'users';
async function system() {
  const a = await api('admin');
  S.users = a.users;
  content(
    titleBar(
      '系统管理',
      '每日首次业务写入前自动备份。请定期下载完整备份，另存到其他设备。',
      button('backup', '数据备份', 'database-backup') +
        button('editUser', '新增用户', 'user-plus', 'primary'),
    ) +
      (sysTab === 'users'
        ? `<div class="grid3 roleSummary">${[
            ['admin', 'shield-check', '全部业务权限，可管理用户、接口、备份和单据冲销。'],
            ['staff', 'notebook-pen', '可录单、维护资料、录入行情、保存方案和导出。'],
            ['viewer', 'eye', '可查询、试算和导出。无法录单或修改经营数据。'],
          ]
            .map(
              ([role, ico, description]) =>
                `<section class="card"><h2>${icon(ico)}${roleNames[role]} ${badge(a.users.filter((u) => u.enabled && u.role === role).length + ' 人启用', 'muted')}</h2><p class="hint">${description}</p></section>`,
            )
            .join('')}</div>`
        : '') +
      `<section class="card data">${tabs('sysTab', { users: '用户与权限', log: '审计日志' }, sysTab)}<div id="sysList"></div></section>`,
  );
  if (sysTab === 'users')
    $('#sysList').innerHTML = table(
      ['账号', '姓名', '权限', '状态', '操作'],
      a.users.map((u) =>
        tr(
          esc(u.username),
          esc(u.display),
          roleNames[u.role],
          u.enabled ? badge('正常') : badge('已停用', 'muted'),
          button('editUser', '编辑', '', 'text', u.id),
        ),
      ),
    );
  else
    bindPages(
      a.log,
      ['时间', '操作人', '操作', '详情'],
      (r) => tr(r.ts, esc(r.display), esc(r.action), esc(r.detail)),
      $('#sysList'),
    );
}
actions.sysTab = (id) => {
  sysTab = id;
  return system();
};
actions.backup = () => api('backup', {}, true);
actions.editUser = (id) => {
  const u = S.users.find((x) => x.id === +id) || {};
  formModal(
    id ? '编辑用户' : '添加用户',
    `<div class="grid2">${
      field('登录账号', 'username', u.username, 'text', id ? 'disabled' : 'required') +
      field('显示名', 'display', u.display, 'text', 'required') +
      select(
        '权限',
        'role',
        Object.entries(roleNames)
          .map(([k, n]) => opt(k, n, u.role || 'staff'))
          .join(''),
      ) +
      (id ? select('状态', 'enabled', opt(1, '启用', u.enabled) + opt(0, '停用', u.enabled)) : '')
    }</div>` +
      field(
        id ? '新密码（留空保留原密码）' : '初始密码（至少 12 位）',
        'password',
        '',
        'password',
        `minlength="12" maxlength="100" autocomplete="new-password" ${id ? '' : 'required'}`,
      ),
    async (d) => {
      await api('users', { ...d, id, enabled: d.enabled !== '0' });
      Object.assign(S, await api('me'));
      await done();
    },
  );
};
Object.assign(pages, { ledger, stock, master, reports, system });
