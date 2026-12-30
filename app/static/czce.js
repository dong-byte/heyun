'use strict';
// 查询页面展示官方日文件的所有月份合约，保存范围由服务端按店内商品映射核验。
const czIndex = 'https://www.czce.com.cn/cn/jysj/mrhq/H077003001index_1.htm';
const czSource = (url, label) =>
  `<a href="${esc(url)}" class="btn text small" target="_blank" rel="noopener noreferrer">${esc(label)} ${icon('external-link', 14)}</a>`;
const czNumber = (n, places = 2) => (n == null ? '—' : fmt(n / 100, places));
const czMove = (x) => (x.settle != null && x.prev ? x.settle - x.prev : null);
const czPct = (x) => (czMove(x) == null ? null : (100 * czMove(x)) / x.prev);
const czSigned = (n, sign = '', places = 2) =>
  n == null
    ? '—'
    : `<span class="${n > 0 ? 'czRise' : n < 0 ? 'czFall' : 'czFlat'}">${n > 0 ? '+' : ''}${fmt(n, places)}${sign}</span>`;
const czOrder = (a, b) =>
  b.day.localeCompare(a.day) ||
  (b.volume ?? -1) - (a.volume ?? -1) ||
  a.original.localeCompare(b.original);
const czEligible = (x) => x.mapped && x.settle != null;
const czSpan = (items) => {
  const days = unique(items.map((x) => x.day)).sort();
  return days.length > 1 ? days[0] + ' 至 ' + days.at(-1) : days[0];
};
function czStudy(el, id, r, data) {
  const points = data.records
    .filter((x) => x.original === r.original)
    .sort((a, b) => a.day.localeCompare(b.day));
  const months = data.records
    .filter((x) => x.symbol === r.symbol && x.day === r.day)
    .sort((a, b) => a.contract.localeCompare(b.contract));
  mountPriceStudy(el, {
    id,
    title: `${r.label} · ${r.original} 行情分析`,
    monthTitle: `${r.label} · 各月合约对比`,
    history: points,
    months: r.mapped ? months : [],
    fields: futureMetrics,
    unit: r.mapped ? '元/吨' : '原表单位',
    preview: true,
  });
}
function czInspect(r, data) {
  const line = '<div class="priceStudy" id="czStudy"></div>';
  const qty = (v) => (v == null ? '—' : fmt(v, 0) + ' 手');
  const price = (v) => czNumber(v);
  modal(
    `${r.label} · ${r.original}　${r.day}`,
    `<div class="czInspect"><div class="czTop">${badge(r.mapped ? '对应 ' + S.symbols[r.symbol][2] + ' · ' + r.contract : '仅供市场观察', r.mapped ? 'green' : 'muted')}${czSource(r.url, '交易所日文件')}</div>
 ${r.volume === 0 ? box('当日无成交，结算价不能视为实际成交价。', 'warn') : ''}
 <div class="grid2"><div>${kv('今结算', price(r.settle)) + kv('昨结算', price(r.prev)) + kv('今开盘', price(r.open)) + kv('今收盘', price(r.close)) + kv('最高 / 最低', price(r.high) + ' / ' + price(r.low)) + kv('交割结算价', price(r.delivery))}</div><div>${kv('收盘较昨结算', czSigned(r.close == null || r.closeChange == null ? null : r.closeChange / 100)) + kv('结算较昨结算', czSigned(r.settle == null || r.settleChange == null ? null : r.settleChange / 100)) + kv('成交量', qty(r.volume)) + kv('持仓量', qty(r.interest)) + kv('持仓增减', czSigned(r.interestChange, ' 手', 0)) + kv('成交额（万元）', price(r.turnover))}</div></div>
 <p class="hint">${r.mapped ? '价格为元/吨。结算折合 ' + (r.settle ? fmt(r.settle / 200000, 4) + ' 元/斤' : '—') + '，仅作期货报价参考。' : '价格沿用交易所原表口径。'} 缺失或未形成的价格显示为横线。</p>${line}</div>`,
    true,
  );
  czStudy($('#czStudy'), 'czTrend', r, data);
}
function czCards(rows) {
  const active = unique(rows.filter((r) => r.mapped && r.volume > 0 && r.settle).map((x) => x.symbol));
  const chosen = ['PK', 'OI', 'RM', 'SO', 'SR', 'AP', ...active].filter((k) => active.includes(k));
  return unique(chosen)
    .slice(0, 4)
    .map((s) => {
      const x = rows.find((r) => r.symbol === s && r.volume > 0 && r.settle);
      return `<button type="button" class="card czTile" data-act="czKind" data-id="${s}"><span><b>${esc(x.label)}</b><small>${x.original}</small>${icon('arrow-up-right', 15)}</span><span><strong>${czNumber(x.settle)}</strong>${czSigned(czPct(x), '%')}</span><div>成交 ${quoteCount(x.volume)} 手</div></button>`;
    })
    .join('');
}
function czConfirm(data, list, symbol) {
  const codes = unique(list.map((x) => x.symbol));
  const label = symbol ? `${list[0].label} ${symbol}` : `全部可关联品种 · ${codes.length} 种`;
  const zero = list.filter((r) => r.volume === 0).length;
  formModal(
    '核对郑商所导入范围',
    `<div class="czConfirm">${kv('品种', esc(label)) + kv('实际交易日', czSpan(list)) + kv('合约日记录', `${list.length} 条 · 含 ${zero} 条零成交`)}<p>${codes.map((k) => esc(S.symbols[k][1] + ' ' + k)).join('、')}</p>${box('仅保存期现分析所需的结算、收盘、昨结算、成交量、持仓量和来源。重复值跳过，发现同来源数据冲突则整批取消。不会生成购销单据。')}</div>`,
    async () => {
      const result = await api('futures/apply', { code: data.code, symbol });
      followImport(list);
      closeModal();
      toast(`已保存 ${result.inserted} 条，跳过重复 ${result.duplicate} 条`);
      location.hash = 'futures';
    },
    '确认保存 ' + list.length + ' 条',
  );
}
function czRender(el, data) {
  const sorted = [...data.records].sort(czOrder);
  const recent = data.files[0],
    latest = sorted.filter((r) => r.day === recent.day);
  const names = Object.fromEntries(sorted.map((x) => [x.symbol, x.label]));
  const mapped = unique(sorted.filter((x) => x.mapped).map((x) => x.symbol)).sort();
  const other = Object.keys(names)
    .filter((k) => !mapped.includes(k))
    .sort();
  const options = (keys) => keys.map((k) => opt(k, `${k} · ${names[k]}`)).join('');
  const tiles = czCards(latest);
  el.innerHTML = `<div class="czTop"><div><h2>${recent.day} ${badge('日结算')}</h2><span>${Object.keys(names).length} 个品种 · 共 ${data.files.length} 个交易日 · ${sorted.length} 条合约日记录</span></div>${czSource(recent.url, '查看当日原文')}</div>
 ${data.missing.length ? `<p class="hint">未发布或休市，已跳过 ${data.missing.join('、')}。</p>` : ''}
 ${tiles ? `<div class="czTiles">${tiles}</div><p class="hint">上方展示 ${recent.day} 部分关联品种当日成交量最大的月份合约。结算价为元/吨，涨跌幅按昨结算计算。点击卡片筛选品种。</p>` : ''}
 <section class="card czData"><div class="czFilters"><div><h2>合约明细</h2><span id="czCount"></span></div>
 <select aria-label="品种筛选" id="czSymbol">${opt('', '全部品种') + opt('*', '可关联店内商品')}<optgroup label="可关联品种">${options(mapped)}</optgroup><optgroup label="其他品种">${options(other)}</optgroup></select>
 <select aria-label="排列方式" id="czSort">${opt('volume', '日期与成交量') + opt('interest', '日期与持仓量') + opt('month', '合约与日期') + opt('rise', '结算涨幅由高到低') + opt('fall', '结算涨幅由低到高')}</select>
 <div id="czApply"></div></div><div id="czRangeStudy" class="priceStudy"></div><div id="czRows"></div>
 <p class="hint">点击原合约代码查看开盘价、最高价、最低价、成交额、持仓增减和多日走势。计价单位以日文件对应合约为准，成交和持仓单位为手。仅匹配店内品种且有结算价的合约可保存。预览 10 分钟内有效。</p></section>`;
  const selector = $('#czSymbol', el);
  let plottedKey;
  const refresh = () => {
    const key = selector.value,
      order = $('#czSort', el).value;
    const list = sorted.filter((r) => (key === '*' ? r.mapped : !key || r.symbol === key));
    if (order === 'month')
      list.sort((a, b) => a.original.localeCompare(b.original) || b.day.localeCompare(a.day));
    if (order === 'interest')
      list.sort((a, b) => b.day.localeCompare(a.day) || (b.interest ?? -1) - (a.interest ?? -1));
    if (order === 'rise' || order === 'fall')
      list.sort((a, b) => {
        const v = (x) => (czPct(x) == null ? -Infinity : czPct(x) * (order === 'rise' ? 1 : -1));
        return v(b) - v(a);
      });
    const eligible = list.filter(czEligible);
    if (data.files.length > 1 && key !== plottedKey) {
      const row = preferredFuture(eligible.length ? eligible : list);
      czStudy($('#czRangeStudy', el), 'czRangeTrend', row, data);
      plottedKey = key;
    }
    $('#czCount', el).textContent = `${list.length} 条`;
    $('#czApply', el).innerHTML = eligible.length
      ? button('czSave', '导入期现分析 · ' + eligible.length + ' 条', 'download', 'primary')
      : badge('仅浏览', 'muted');
    actions.czSave = () => czConfirm(data, eligible, key === '*' ? '' : key);
    actions.czInspect = (id) => czInspect(list[Number(id)], data);
    const ids = new Map(list.map((x, i) => [x, i]));
    bindPages(
      list,
      ['交易日', '品种', '原合约', '今结算', '结算涨跌幅', '收盘', '昨结算', '成交量', '持仓量'],
      (x) =>
        tr(
          x.day,
          esc(x.label),
          button('czInspect', x.original, '', 'text', ids.get(x)),
          `<b>${czNumber(x.settle)}</b>`,
          czSigned(czPct(x), '%'),
          czNumber(x.close),
          czNumber(x.prev),
          x.volume === 0 ? badge('无成交', 'muted') : quoteCount(x.volume),
          quoteCount(x.interest),
        ),
      $('#czRows', el),
    );
    $$('.czTile', el).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === key)));
  };
  selector.onchange = $('#czSort', el).onchange = refresh;
  actions.czKind = (id) => {
    selector.value = selector.value === id ? '' : id;
    refresh();
  };
  refresh();
}
pages.czce = (entry) => {
  const range = `<div id="czDays" class="czDays">${dateInput('开始日期', 'start', shift(S.today, -13)) + dateInput('结束日期', 'end', S.today)}</div>`;
  content(
    titleBar(
      '郑商所日行情',
      '郑州商品交易所公开期货日文件 · 仅查询时联网，保存前可核对合约。',
      czSource(czIndex, '交易所原页') + link('futures', '期现分析', 'trending-up'),
    ) +
      `<form id="czQuery" class="card">${bdSegments('czMode', { latest: '最近发布', day: '指定日期', range: '日期区间' }, 'latest')}
 <div id="czDates"><p class="hint">从今天起向前查找最近 14 天已发布的日文件。</p></div><button id="czGo" type="submit" class="btn primary">${icon('refresh-cw', 16)} 查询行情</button></form><div id="czReport" aria-live="polite"></div>`,
  );
  const form = $('#czQuery'),
    out = $('#czReport'),
    go = $('#czGo');
  let mode = 'latest',
    busy = false;
  async function load() {
    if (busy || !form.reportValidity()) return;
    busy = true;
    makeBusy(go, true);
    $$('[data-act=czMode]', form).forEach((b) => (b.disabled = true));
    const params = { channel: 'czce_board', mode, ...formData(form) };
    $$('input', form).forEach((i) => (i.disabled = true));
    out.innerHTML = `<div class="card czPending">${icon('clock-3', 20)} 正在读取交易所日文件并核对成交量、持仓量…</div>`;
    try {
      const data = await api('futures/preview', params);
      if (out.isConnected) czRender(out, data);
    } catch (e) {
      if (out.isConnected) out.innerHTML = box(esc(e.message), 'warn');
    } finally {
      busy = false;
      makeBusy(go, false);
      $$('input,[data-act=czMode]', form).forEach((b) => (b.disabled = false));
    }
  }
  actions.czMode = (id) => {
    mode = id;
    $$('[data-act=czMode]', form).forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.id === mode)),
    );
    $('#czDates', form).innerHTML =
      mode === 'day'
        ? dateInput('交易日', 'day', S.today)
        : mode === 'range'
          ? range + '<small>最多 14 天</small>'
          : '<p class="hint">从今天起向前查找最近 14 天已发布的日文件。</p>';
    out.innerHTML = '';
    if (mode === 'latest') load();
  };
  form.oninput = () => {
    out.innerHTML = '';
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    load();
  };
  if (entry === 'range') actions.czMode('range');
  load();
};
