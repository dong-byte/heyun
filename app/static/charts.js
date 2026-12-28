'use strict';
const palette = ['#138461', '#8fc668', '#efa951', '#62b9b5', '#658eca', '#cf91a5', '#9083c9', '#d08455'];
function smooth(points) {
  return points
    .map(([x, y], i) => {
      if (!i) return `M${x},${y}`;
      const [a, b] = points[i - 1],
        m = (a + x) / 2;
      return `C${m},${b} ${m},${y} ${x},${y}`;
    })
    .join(' ');
}
function spark(arr, c, id) {
  const min = Math.min(...arr),
    max = Math.max(...arr),
    line = smooth(
      arr.map((v, i) => [(i * 90) / (arr.length - 1), 29 - (24 * (v - min)) / (max - min || 1)]),
    );
  return `<svg class="spark" viewBox="0 0 92 36"><defs><linearGradient id="s${id}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${c}" stop-opacity=".23"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs><path d="${line} L90 36H0Z" fill="url(#s${id})"/><path d="${line}" stroke="${c}" stroke-width="2.1" fill="none" stroke-linecap="round"/></svg>`;
}
function lineChart(el, labels, series, unit = '元', curved = true, zoom = false) {
  const w = Math.max(310, el.clientWidth),
    h = el.clientHeight || 230,
    l = w < 450 ? 45 : 57,
    t = 14,
    b = 32,
    right = 20,
    inner = w - l - right;
  const values = series.flatMap((s) => s.values).map(Number),
    pad = zoom ? Math.max(0.02, (Math.max(...values) - Math.min(...values)) * 0.25) : 0,
    max = Math.max(...values, 0.01) + pad,
    min = zoom ? Math.max(0, Math.min(...values) - pad) : Math.min(0, ...values);
  const raw = (max - min) / 4,
    power = 10 ** Math.floor(Math.log10(raw)),
    step = ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * power >= raw) || 10) * power;
  const bottom = Math.floor(min / step) * step,
    top = Math.ceil(max / step) * step,
    xf = (i) => l + (inner * i) / (labels.length - 1),
    yf = (v) => t + ((top - v) * (h - t - b)) / (top - bottom);
  let grid = '',
    lines = '';
  for (let i = 0; i <= Math.round((top - bottom) / step); i++) {
    let v = bottom + i * step,
      y = yf(v);
    grid += `<path d="M${l} ${y}H${w - right}" stroke="#e3eae6" ${Math.abs(v) < 1e-8 ? '' : 'stroke-dasharray="4 4"'}/><text x="${l - 10}" y="${y + 4}" text-anchor="end">${Math.abs(v) > 99999 ? +(v / 10000).toFixed(2) + '万' : +v.toFixed(4)}</text>`;
  }
  const every = Math.max(1, Math.ceil((labels.length - 1) / Math.floor(inner / 46)));
  labels.forEach((day, i) => {
    if (i === labels.length - 1 || (i % every === 0 && i < labels.length - every))
      grid += `<text x="${xf(i)}" y="${h - 5}" text-anchor="middle">${esc(day)}</text>`;
  });
  series.forEach((s, j) => {
    const pts = s.values.map((v, i) => [xf(i), yf(+v)]),
      d = curved ? smooth(pts) : 'M' + pts.map((p) => p.join(',')).join(' L');
    const gid = 'c' + el.id + j;
    lines += `<defs><linearGradient id="${gid}" x1="0" x2="0" y1="0" y2="1"><stop stop-color="${s.color}" stop-opacity=".17"/><stop offset="1" stop-color="${s.color}" stop-opacity="0.005"/></linearGradient></defs><path d="${d} L${w - right} ${yf(zoom ? bottom : 0)}H${l}Z" fill="url(#${gid})"/><path d="${d}" stroke="${s.color}" stroke-width="2.6" fill="none" stroke-linecap="round"/>`;
    if (labels.length <= 10)
      lines += pts
        .map(
          ([x, y]) =>
            `<circle cx="${x}" cy="${y}" r="3.7" stroke-width="2" fill="white" stroke="${s.color}"/>`,
        )
        .join('');
  });
  el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${series.map((s) => s.title).join('、')}趋势">${grid}${lines}<g class="cursor"></g></svg><div class="tip" hidden></div>`;
  const tip = $('.tip', el),
    cursor = $('.cursor', el);
  el.onpointermove = (e) => {
    const x = e.clientX - el.getBoundingClientRect().left;
    const i = Math.min(
      labels.length - 1,
      Math.max(0, Math.round(((x - l) / inner) * (labels.length - 1))),
    );
    cursor.innerHTML =
      `<path d="M${xf(i)} ${t}V${h - b}" stroke="#94aba2" stroke-dasharray="3 3"/>` +
      series
        .map(
          (s) =>
            `<circle cx="${xf(i)}" cy="${yf(s.values[i])}" r="5" fill="${s.color}" stroke="white" stroke-width="2"/>`,
        )
        .join('');
    tip.innerHTML =
      `<b>${esc(labels[i])}</b>` +
      series
        .map(
          (s) =>
            `<div><i style="background:${s.color}"></i>${s.title}　${fmt(s.values[i])} ${unit}</div>`,
        )
        .join('');
    tip.hidden = false;
    tip.style.left = (xf(i) > w / 2 ? xf(i) - tip.offsetWidth - 10 : xf(i) + 10) + 'px';
  };
  el.onpointerleave = () => {
    tip.hidden = true;
    cursor.innerHTML = '';
  };
}
const dot = (color, name) => `<span class="dot"><i style="background:${color}"></i>${esc(name)}</span>`;
function donut() {
  const rows = S.products.filter((p) => p.qty > 0).sort((a, b) => b.qty - a.qty),
    total = rows.reduce((n, p) => n + p.qty, 0);
  if (!total) return empty('暂无库存');
  let offset = 0;
  let circles = '',
    legend = '';
  rows.forEach((p, i) => {
    let len = (p.qty * 100) / total;
    let color = palette[i % palette.length];
    circles += `<circle cx="85" cy="85" r="68" pathLength="100" fill="none" stroke="${color}" stroke-width="24" stroke-dasharray="${Math.max(0.1, len - 0.52)} ${100 - Math.max(0.1, len - 0.52)}" stroke-dashoffset="${-offset}" transform="rotate(-90 85 85)"><title>${esc(p.name)} ${kg(p.qty)} 公斤</title></circle>`;
    offset += len;
    legend += `<div title="${esc(label(p))} · ${kg(p.qty)} 公斤">${dot(color, p.name)}<b>${fmt(len, 1)}%</b></div>`;
  });
  return `<div class="donutarea"><div class="ring"><svg viewBox="0 0 170 170">${circles}</svg><div><strong>${kg(total)}</strong><span>总库存 (kg)</span></div></div><div class="legends">${legend}</div></div>`;
}
function daily(n) {
  const rows = [];
  for (let i = n - 1; i >= 0; i--) {
    const date = daysAgo(i),
      row = { date, revenue: 0, profit: 0, qty: 0, count: 0 };
    S.docs
      .filter((d) => !d.reversed_at && d.day === date)
      .forEach((d) => {
        if (d.kind === 'sale') {
          row.revenue += d.amount;
          row.profit += d.amount - d.cost - d.fee;
          row.qty += d.qty;
          row.count++;
        } else if (d.kind === 'loss') row.profit -= d.cost;
        else if (d.kind === 'expense') row.profit -= d.amount;
      });
    rows.push(row);
  }
  return rows;
}
let trendDays = 7;
function drawTrend() {
  const el = $('#trend');
  if (!el) return;
  const r = daily(trendDays);
  lineChart(
    el,
    r.map((x) => x.date.slice(5).replace('-', '/')),
    [
      { title: '销售额', color: '#128761', values: r.map((x) => x.revenue / 100) },
      { title: '经营利润', color: '#edaa40', values: r.map((x) => x.profit / 100) },
    ],
  );
}
actions.period = (id) => {
  trendDays = Number(id);
  $('#trendTabs').innerHTML = periodTabs();
  drawTrend();
};
const periodTabs = () => tabs('period', { 7: '近 7 天', 30: '近 30 天' }, String(trendDays));
function dashboard() {
  const today = dat(S.today);
  const hr = (new Date().getUTCHours() + 8) % 24;
  const greet =
    hr < 6 ? '夜深了' : hr < 11 ? '上午好' : hr < 14 ? '中午好' : hr < 18 ? '下午好' : '晚上好';
  const r = daily(14);
  const metrics = [
    ['近 7 日销售额', 'revenue', 'wallet', '#128861', 'mint'],
    ['近 7 日经营利润', 'profit', 'trending-up', '#467ad5', 'blue'],
    ['近 7 日销量', 'qty', 'package', '#df9631', 'amber'],
    ['近 7 日销售单', 'count', 'clipboard-list', '#8c72cd', 'purple'],
  ];
  const cards = metrics
    .map(([l, k, ic, c, cls], i) => {
      const arr = r.map((row) => row[k]),
        sum = (items) => items.reduce((a, v) => a + v, 0),
        curr = sum(arr.slice(7)),
        prev = sum(arr.slice(0, 7)),
        delta = prev ? ((curr - prev) / Math.abs(prev)) * 100 : null;
      return `<article class="card metric"><div><span class="tile ${cls}">${icon(ic, 19)}</span>${l}</div><strong>${i < 2 ? '<small>¥</small> ' + yuan(curr) : i === 2 ? kg(curr) + ' <em>kg</em>' : curr + ' <em>笔</em>'}</strong><footer>较前 7 日 <b class="${delta < 0 ? 'neg' : 'pos'}">${delta == null ? '—' : icon(delta < 0 ? 'arrow-down-right' : 'arrow-up-right', 14) + fmt(Math.abs(delta), 1) + '%'}</b></footer>${spark(arr.slice(-10), c, i)}</article>`;
    })
    .join('');
  const recent = S.docs
    .slice(0, 5)
    .map((d) =>
      tr(
        button('docDetail', d.serial, '', 'text', d.id),
        tagKind(d.kind),
        esc(product(d.product)?.name || d.note),
        d.qty ? kg(d.qty) : '—',
        '¥ ' + yuan(d.amount || d.cost),
        d.reversed_at ? badge('已冲销', 'muted') : d.day.slice(5),
      ),
    );
  const warnings = warnList();
  const low = warnings
    .map(
      (p) =>
        `<div class="lowrow"><div class="food">${produce(p.name)}</div><div><b>${esc(p.name)}</b><p>预警线 ${kg(p.threshold)} kg</p></div><strong>${kg(p.qty)} kg</strong>${onlyWrite(button('restock', '补货', '', 'small', p.id))}</div>`,
    )
    .join('');
  const t = S.peanuts;
  const hero = `<section class="hero"><div><h1>${greet}，${esc(S.user.display)}</h1><p>${S.today.replace(/-/, ' 年 ').replace(/-/, ' 月 ')} 日　星期${'日一二三四五六'[today.getUTCDay()]}<span class="sep"></span>正式账套</p><div class="actions">${link('nuts', '花生收购', 'scale', 'primary')}${link('market/peanut', '花生米行情', 'store', 'soft') + link('reports', '经营报表', 'chart-line', 'soft')}</div></div></section>`;
  const peanutSummary = `<div class="sectionHead"><h2>花生业务</h2>${link('nutProfit', '余货保本 ›', '', 'text')}</div><div class="metrics nutTotals">${stat('在库重量 · 斤', jin(t.qty)) + stat('库存成本 · 元', yuan(t.cost)) + stat('累计净销售额 · 元', yuan(t.revenue)) + stat('累计已实现利润 · 元', yuan(t.profit), t.profit < 0 ? 'neg' : 'pos')}</div>`;
  const shortcuts = [
    ['nuts', 'scale', '过磅收购', '记录车重、车皮、包数和扣重，收购时可直接新建客户。', '进入收购'],
    [
      'peanutStock',
      'boxes',
      '分级与出货',
      '可登记已有库存，按等级和去向跟踪每批余量及成本。',
      '查看批次',
    ],
    ['market/peanut', 'store', '查询市场报价', '按需查询官网报价，核对采价日期和包装扣重。', '查询行情'],
    [
      'master',
      'clipboard-list',
      '通用购销',
      '其他商品按公斤核算。先建商品和往来单位，再录入购销单。',
      '维护基础资料',
    ],
  ]
    .map(
      ([to, ic, title, desc, action]) =>
        `<a class="card startCard" href="#${to}"><span class="tile mint">${icon(ic, 20)}</span><h3>${title}</h3><p>${desc}</p><b>${action} ${icon('arrow-right', 15)}</b></a>`,
    )
    .join('');
  if (!S.docs.length) {
    content(
      hero +
        peanutSummary +
        `<div class="sectionHead"><h2>${S.nutCount ? '常用操作' : '开始记账'}</h2>${canWrite() ? link('customers', '客户档案 ›', '', 'text') : ''}</div><div class="metrics startGrid">${shortcuts}</div>` +
        (S.nutCount ? '' : box('已在库的花生可先到「分级与库存」登记期初。新收的花生请直接过磅收购。')),
    );
    return;
  }
  content(`${hero}${peanutSummary}<div class="sectionHead"><h2>通用购销</h2>${onlyWrite(button('newDoc', '新增单据', 'plus', 'small'))}</div><div class="metrics">${cards}</div><div class="dashboardGrid">${panel('经营趋势', `<div class="chartlegend">${dot('#128761', '销售额')}${dot('#edaa40', '经营利润')}<span class="hint">单位 / 元</span></div><div class="chart" id="trend"></div>`, `<div id="trendTabs">${periodTabs()}</div>`, 'trends')}
 ${panel('库存构成', donut(), link('stock', '查看库存 ›', '', 'text muted'), 'inventoryPie')}
 ${panel('最近单据', table(['单据编号', '业务类型', '商品 / 用途', '数量 (kg)', '金额 (元)', '日期'], recent), link('ledger', '全部单据 ›', '', 'text muted'), 'recent')}
 ${panel('库存预警 ' + (warnings.length ? badge(warnings.length, 'amber') : ''), low || empty('暂无库存预警'), link('stock', '查看详情 ›', '', 'text muted'))}</div>`);
  drawTrend();
}
function produce(name) {
  if (!['西红柿', '苹果', '土豆', '黄瓜', '桔子', '东北大米'].includes(name)) return icon('leaf', 20);
  const shapes = {
    西红柿:
      '<path fill="#ef7050" d="M20 10C-2 2 0 37 20 35C40 37 42 2 20 10"/><path fill="#51934b" d="M18 10L8 7L14 13L10 17L20 14L29 17L26 12L33 7L22 9L24 3H20Z"/>',
    土豆: '<path fill="#d8a359" d="M30 31C15 43 -3 23 9 14S33 0 36 15S34 28 30 31"/><path d="M12 20l4-3M23 26h1M28 12h1" stroke="#916a36" stroke-width="3" stroke-linecap="round"/>',
    黄瓜: '<path d="M7 31Q24 30 33 9" fill="none" stroke="#24854b" stroke-width="10" stroke-linecap="round"/><path d="M6 29Q23 28 31 7" fill="none" stroke="#91c95b" stroke-width="3" stroke-dasharray="4 2"/>',
    东北大米:
      '<path fill="#b9975a" d="M13 11L9 4H29L26 11Q46 38 20 36Q-4 36 13 11"/><rect x="12" y="9" width="16" height="4" rx="2" fill="#a6663b"/><circle fill="#fff4cc" cx="20" cy="25" r="8"/>',
  };
  return `<svg width="32" height="32" viewBox="0 0 40 40">${shapes[name] || `<circle fill="${name === '苹果' ? '#d95342' : '#ffab34'}" cx="20" cy="23" r="14"/><path d="M20 11Q18 1 34 4Q34 12 20 11" fill="#4a994e"/><path d="M10 21L13 16" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".6"/>`}</svg>`;
}
pages.home = dashboard;
