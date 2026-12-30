'use strict';
let grainChoice = '';
const grainCurrent = () => grainChoice || '花生米';
const grainProfiles = () => Object.values(S.profiles).sort((a, b) => a.name.localeCompare(b.name, 'zh'));
const families = ['油料', '豆类', '谷物', '稻米', '杂粮', '食用油', '加工品', '副产品', '水果', '蔬菜'];
const hasChain = (name) => !!(S.profiles[name]?.listed || S.profiles[S.profiles[name]?.template]?.listed);
const outputOpts = (v = '', all = '') =>
  grainOpts(v, all) +
  `<optgroup label="加工产物">${S.outputs
    .filter((n) => !S.profiles[n])
    .map((n) => opt(n, n, v))
    .join('')}</optgroup>`;
const grainOpts = (value = '', all = '', base = false) => {
  const items = grainProfiles().filter((p) => !base || p.listed);
  return (
    (all ? opt('', all, value) : '') +
    families
      .map(
        (k) =>
          `<optgroup label="${k}">${items
            .filter((p) => p.family === k)
            .map((p) => opt(p.name, p.name, value))
            .join('')}</optgroup>`,
      )
      .join('')
  );
};
const grainBar = () =>
  `<div class="grainBar"><select id="grainChoice" aria-label="筛选经营品类">${grainOpts(grainChoice, '全部品类')}</select>${link('varieties', '品类库', 'wheat', 'text')}${link('board', '数据看板', 'chart-column', 'text')}${link('futures', '期现分析', 'trending-up', 'text')}</div>`;
function wireGrain() {
  $('#grainChoice').onchange = (e) => {
    grainChoice = e.target.value;
    route();
  };
}
const profileTag = (p) =>
  p.direct
    ? badge(S.symbols[p.direct][0] + ' · ' + p.direct, 'blue')
    : badge(p.template ? '店内别名' : '规模现货', 'muted');
let grainFamily = '',
  grainQuery = '';
pages.varieties = async () => {
  const list = grainProfiles().filter((p) => p.listed || p.template);
  const tab = () =>
    tabs(
      'grainTab',
      Object.fromEntries(
        ['', ...families.filter((k) => list.some((p) => p.family === k)), '自定义'].map((k) => [
          k,
          k || '全部',
        ]),
      ),
      grainFamily,
    );
  content(
    titleBar(
      '经营品类库',
      `${list.filter((p) => p.listed).length} 个经营条目 · 对应期货品种，或 2025 年中国同类商品单向进出口净重达 5 万吨。`,
      link('peanutStock', '分级与库存', 'boxes') +
        onlyWrite(button('grainAdd', '添加店内别名', 'plus', 'primary')),
    ) +
      `<section class="card grainLibrary"><div class="libHead"><div id="grainTabs">${tab()}</div><input id="gSearch" placeholder="搜品名、用途、合约代码" aria-label="搜索经营品类" value="${esc(grainQuery)}"></div><div id="libList"></div><p class="hint">品类库只提供录入模板，不会生成任何库存或报价。质检与等级按实际结果填写，同一商品请固定使用一个品类名。</p></section>`,
  );
  function draw() {
    const q = grainQuery.toLowerCase().trim();
    const visible = list.filter(
      (p) =>
        (!grainFamily || (grainFamily === '自定义' ? p.template : p.family === grainFamily)) &&
        [p.family, p.name, p.direct, ...p.checks, ...p.use, ...p.grades]
          .join(' ')
          .toLowerCase()
          .includes(q),
    );
    $('#libList').innerHTML =
      families
        .map((k) => {
          const rows = visible.filter((p) => p.family === k);
          return !rows.length
            ? ''
            : `<div class="libGroup"><h3>${k} <small>${rows.length}</small></h3><div class="libCards">${rows.map((p) => `<button class="libCard" data-act="grainDetail" data-id="${esc(p.name)}"><div><b>${esc(p.name)}</b>${profileTag(p)}</div><p>${esc(p.checks.slice(0, 3).join(' · '))}</p><span>${esc(p.use.slice(0, 3).join(' / '))}${icon('chevron-right', 15)}</span></button>`).join('')}</div></div>`;
        })
        .join('') || empty('没有匹配的品类');
  }
  actions.grainTab = (id) => {
    grainFamily = id;
    $('#grainTabs').innerHTML = tab();
    draw();
  };
  $('#gSearch').oninput = (e) => {
    grainQuery = e.target.value;
    draw();
  };
  draw();
};
actions.grainAdd = () =>
  formModal(
    '添加店内别名',
    field('店内名称', 'name', '', 'text', 'required maxlength="32"') +
      select(
        '沿用哪种质检和加工模板',
        'template',
        grainOpts(grainCurrent(), '请选择基础品类', true),
        'required',
      ) +
      box('仅用于已入选商品的店内别名，独立记账。不同品种请直接在收购时填写。'),
    async (d) => {
      await api('grains', d);
      grainChoice = d.name.trim();
      grainFamily = '自定义';
      grainQuery = '';
      await done('品类已添加');
    },
  );
actions.grainDetail = (name) => {
  const p = S.profiles[name];
  modal(
    name + ' · ' + p.family,
    profileTag(p) +
      kv('质检记录', esc(p.checks.join('、'))) +
      kv('规格 / 分级', esc(p.grades.join('、'))) +
      kv('可选去向', esc(p.use.join('、'))) +
      kv(
        '期货参考',
        p.direct ? esc(S.symbols[p.direct][1] + ' ' + p.direct) : '无直接对应合约，可选关联品种观察',
      ) +
      box(esc(p.hint)) +
      `<footer>${(hasChain(name) ? link('academy/' + encodeURIComponent(name), '图文教程', 'book-open', 'soft') + link('chain/' + encodeURIComponent(name), '产业链定价', 'calculator', 'soft') : '') + button('processTrial', '加工测算', '', '', name) + button('grainGoto', '期现分析', '', '', 'futures') + button('grainGoto', '余货保本', '', '', 'nutProfit') + button('grainGoto', '库存', '', '', 'peanutStock') + onlyWrite(button('grainGoto', '收购入库', 'scale', 'primary', 'nuts'))}</footer>`,
  );
  actions.grainGoto = (page) => {
    grainChoice = name;
    location.hash = page + (page === 'nuts' ? '/buy' : '');
  };
};
function grainFields() {
  return `<div class="grid3">${select('经营品类', 'commodity', grainOpts(grainCurrent()), 'required') + field('种植品种', 'variety', '', 'text', 'maxlength=32 list=varietyNames placeholder=按种源或供应单填写') + '<datalist id=varietyNames></datalist>' + field('原产地', 'origin', '', 'text', 'maxlength="60"') + field('供应批号', 'lotCode', '', 'text', 'maxlength="60"')}</div><div id="grainQuality"></div>`;
}
function wireQuality(form) {
  const control = $('[name=commodity]', form);
  const update = () => {
    const p = S.profiles[control.value];
    const farms = S.farmLinks.filter((x) => x.commodity === p.name);
    const oc = form.elements.origin,
      vc = form.elements.variety;
    if (oc.readOnly) {
      oc.value = '';
      vc.value = '';
      oc.readOnly = vc.readOnly = false;
    }
    $('#grainQuality').innerHTML =
      (farms.length
        ? select(
            '关联生产档案 · 仅用于主批次溯源',
            'fieldId',
            opt('', '不关联') +
              farms.map((x) => opt(x.id, `F${x.id} · ${x.title} · ${x.variety}`)).join(''),
          )
        : '') +
      `<div class="qcHint">${esc(p.hint)}</div><details class="quality"><summary>到期日和质检记录 · ${esc(p.checks.join(' / '))}（选填）</summary><div class="grid3">${field('到期日', 'expiry', '', 'date') + p.checks.map((k, i) => field(esc(k), 'qc' + i, '', 'number', `step="0.0001" min="0" max="${k.endsWith('%') ? 100 : 1000000}"`)).join('')}</div></details>`;
    if (farms.length)
      form.elements.fieldId.onchange = () => {
        const item = farms.find((x) => x.id == form.elements.fieldId.value);
        oc.readOnly = vc.readOnly = !!item;
        oc.value = item?.origin || '';
        vc.value = item?.variety || '';
      };
    $('#varietyNames').innerHTML = nOpts([
      ...new Set(N.stock.filter((x) => x.commodity === p.name && x.variety).map((x) => x.variety)),
    ]);
    if ($('#gradeNames'))
      $('#gradeNames').innerHTML = nOpts([
        ...new Set([...p.grades, ...N.stock.filter((x) => x.commodity === p.name).map((x) => x.spec)]),
      ]);
    if ($('#destNames')) $('#destNames').innerHTML = nOpts(p.use);
  };
  control.onchange = update;
  update();
}
function qualityData(d) {
  return Object.fromEntries(
    S.profiles[d.commodity].checks.map((k, i) => [k, d['qc' + i]]).filter(([, v]) => v),
  );
}
function grainDetails(z) {
  let h = '';
  for (const [k, v] of [
    ['费用归属', z.commodity],
    ['原产地', z.origin],
    ['供应批号', z.lotCode],
    ['主批生产档案', z.fieldId ? 'F' + z.fieldId + ' · ' + z.fieldTitle : ''],
    ['到期日', z.expiry],
    ['加工工序', z.process],
  ])
    if (v) h += kv(k, esc(v));
  if (z.inputQty)
    h += kv(
      '总产出率 / 损耗率',
      `${fmt(100 - (100 * z.waste) / z.inputQty)}% / ${fmt((100 * z.waste) / z.inputQty)}%`,
    );
  if (z.quality && Object.keys(z.quality).length)
    h += kv(
      '质检记录',
      Object.entries(z.quality)
        .map(([k, v]) => esc(k) + ' ' + esc(v))
        .join('　'),
    );
  for (const x of z.count ? [z] : z.packages || [])
    h += kv(
      x.lot ? '整件出货 B' + x.lot : '整件入库',
      `${x.count} 件 × ${jin(x.netEach)} 斤　每件 ${yuan(x.eachPrice)} 元`,
    );
  return h;
}
const packFields = () =>
  num('件数', 'count', '', '件', '1', 1) +
  nQty('每件净重', 'netEach') +
  num('每件单价', 'eachPrice', '', '元', '.01', '.01');
function modeFields() {
  if (nKind === 'buy') {
    const packed = $('[name=buyMode]', dialog).value === 'packed';
    for (const [id, hidden] of [
      ['#wbBuy', packed],
      ['#packBuy', !packed],
    ]) {
      const el = $(id);
      el.hidden = hidden;
      $$('input,select,button', el).forEach((x) => (x.disabled = hidden));
    }
  }
  if (nKind === 'sell')
    for (const row of $$('#nl-inputs .nline')) {
      const packed = $('[name=sellMode]', row).value === 'packed';
      for (const x of $$('input', row))
        x.closest('label').hidden = x.disabled = packed === ['price', 'qty'].includes(x.name);
    }
}

function plotSeries(el, labels, series, unit = '元', zoom = false) {
  if (!el || !labels.length) return;
  const render = () => lineChart(el, labels, series, unit, true, zoom);
  render();
  const watcher = new ResizeObserver(() => {
    if (el.isConnected) render();
    else watcher.disconnect();
  });
  watcher.observe(el);
}
const noData = (label, text, action = '') =>
  `<div class="gEmpty">${icon('chart-column', 28)}<b>${esc(label)}</b><span>${esc(text)}</span>${action}</div>`;
function bars(pairs, showShare = false) {
  const total = sumRows(pairs, (x) => x[1]);
  const max = Math.max(...pairs.map((x) => x[1]));
  if (!max) return empty('暂无可统计金额');
  return `<div class="gBars">${pairs.map(([label, cost], i) => `<div><div class="gEnds"><span>${esc(label)}</span><b>${yuan(cost)}${showShare ? ` <small>${fmt((cost * 100) / total, 1)}%</small>` : ''}</b></div><div class="gTrack"><i style="width:${(cost * 100) / max}%;background:${['#167454', '#469880', '#bd8b3d', '#6297b3', '#8dac64'][i % 5]}"></i></div></div>`).join('')}</div>`;
}
function banner(stats) {
  return `<section class="grainBanner">${stats.map(([title, value, footer]) => `<div><span>${esc(title)}</span><strong>${esc(value)}</strong><small>${esc(footer)}</small></div>`).join('')}</section>`;
}
