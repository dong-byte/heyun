'use strict';
const palette = ['#138461', '#8fc668', '#efa951', '#62b9b5', '#658eca', '#cf91a5', '#9083c9', '#d08455'];
// 等距横轴的分段三次 Hermite 曲线。转折点斜率归零，同向取调和平均，限制在相邻两点之间。
function smooth(points) {
  const slopes = points.slice(1).map((p, i) => p[1] - points[i][1]);
  const tangent = points.map((_, i) => {
    if (!i) return slopes[0];
    if (i === slopes.length) return slopes[i - 1];
    const a = slopes[i - 1],
      b = slopes[i];
    return a * b > 0 ? (2 * a * b) / (a + b) : 0;
  });
  return points
    .map(([x, y], i) => {
      if (!i) return `M${x},${y}`;
      const [x0, y0] = points[i - 1],
        d = (x - x0) / 3;
      return `C${x0 + d},${y0 + tangent[i - 1] / 3} ${x - d},${y - tangent[i] / 3} ${x},${y}`;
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
  series = series.map((s) => ({
    ...s,
    values: s.values.map((v) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v)),
  }));
  const values = series.flatMap((s) => s.values).filter(Number.isFinite);
  if (!values.length || !labels.length) return;
  const w = Math.max(150, el.clientWidth),
    h = el.clientHeight || 230;
  const low = Math.min(...values),
    high = Math.max(...values);
  const precision = series[0].digits ?? (unit === '斤' ? 3 : 2);
  const pad = zoom
    ? Math.max(10 ** -precision, (high - low) * 0.14, low === high ? Math.abs(low) * 0.005 : 0)
    : 0;
  const min = zoom ? (low >= 0 ? Math.max(0, low - pad) : low - pad) : Math.min(0, low);
  const max = zoom ? high + pad : Math.max(0.01, high);
  const raw = (max - min) / 4,
    power = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(
    zoom ? 10 ** -precision : 0,
    ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * power >= raw) || 10) * power,
  );
  const bottom = Math.floor(min / step + 1e-9) * step,
    top = Math.ceil(max / step - 1e-9) * step;
  const scale = Math.max(Math.abs(top), Math.abs(bottom));
  const divisor = scale >= 1e8 && step >= 1e5 ? 1e8 : scale >= 1e5 && step >= 10 ? 1e4 : 1;
  const ticks = Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, i) => {
    const value = bottom + i * step;
    const text =
      String(+(value / divisor).toFixed(6)) + (divisor === 1 ? '' : divisor === 1e4 ? '万' : '亿');
    return { value, text };
  });
  const dates = labels.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  const sameYear = dates && labels[0].slice(0, 4) === labels.at(-1).slice(0, 4);
  const names = labels.map((d) => (sameYear ? d.slice(5) : String(d)));
  const labelSize = Math.max(...names.map((x) => x.length)) * 6.6;
  const l = Math.max(34, ...ticks.map((t) => t.text.length * 7 + 15), labelSize / 2),
    right = Math.max(20, labelSize / 2 + 4);
  const inner = w - l - right,
    t = 16,
    b = 34,
    count = labels.length;
  const xf = (i) => (count === 1 ? l + inner / 2 : l + (inner * i) / (count - 1));
  const yf = (v) => t + ((top - v) * (h - t - b)) / (top - bottom);
  let grid = ticks
    .map(({ value, text }) => {
      const y = yf(value);
      return `<path d="M${l} ${y}H${w - right}" stroke="${Math.abs(value) < 1e-8 ? '#c6d6cf' : '#e1eae6'}" ${Math.abs(value) < 1e-8 ? '' : 'stroke-dasharray="4 4"'}/><text x="${l - 10}" y="${y + 4}" text-anchor="end">${esc(text)}</text>`;
    })
    .join('');
  const slots = Math.min(count - 1, Math.max(1, Math.floor(inner / (labelSize + 25))));
  for (let j = 0; j <= slots; j++) {
    const i = slots ? Math.round((j * (count - 1)) / slots) : 0;
    grid += `<text x="${xf(i)}" y="${h - 8}" text-anchor="middle">${esc(names[i])}</text>`;
  }
  let lines = '';
  series.forEach((s, j) => {
    const gid = 'c' + el.id + j;
    const fill = s.fill ?? (series.length === 1 || !j);
    if (fill)
      lines += `<defs><linearGradient id="${gid}" x1="0" x2="0" y1="0" y2="1"><stop stop-color="${s.color}" stop-opacity=".19"/><stop offset="1" stop-color="${s.color}" stop-opacity=".008"/></linearGradient></defs>`;
    let pts = [];
    // 缺测指标在此处断开。零成交是真实的 0，不能与缺测合并。
    function drawRun() {
      if (!pts.length) return;
      if (pts.length > 1) {
        const d = curved ? smooth(pts) : 'M' + pts.map((p) => p.join(',')).join(' L');
        if (fill)
          lines += `<path d="${d} L${pts.at(-1)[0]} ${yf(zoom ? bottom : 0)}H${pts[0][0]}Z" fill="url(#${gid})"/>`;
        lines += `<path class="chartLine" d="${d}" stroke="${s.color}" stroke-width="${j ? 2 : 2.7}" ${s.dash ? 'stroke-dasharray="6 4"' : ''} fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
      }
      for (const [x, y] of pts) {
        if (pts.length > 1 && (count > 22 || s.dash) && x !== xf(count - 1)) continue;
        const end = x === xf(count - 1);
        if (end && !j) lines += `<circle cx="${x}" cy="${y}" r="9" fill="${s.color}" opacity=".12"/>`;
        lines += `<circle class="chartPoint" cx="${x}" cy="${y}" r="${end ? 4.4 : 3.1}" stroke-width="2" fill="${end ? s.color : 'white'}" stroke="${end ? 'white' : s.color}"/>`;
      }
      pts = [];
    }
    s.values.forEach((value, i) => {
      if (Number.isFinite(value)) pts.push([xf(i), yf(value)]);
      else drawRun();
    });
    drawRun();
  });
  const title = series.map((s) => s.title).join('、');
  el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true">${grid}${lines}<g class="cursor"></g></svg><div class="tip" hidden></div>`;
  const tip = $('.tip', el),
    cursor = $('.cursor', el);
  let current = count - 1;
  el.tabIndex = 0;
  el.setAttribute('role', 'slider');
  el.setAttribute('aria-label', title + '，用左右键逐点查看');
  el.setAttribute('aria-valuemin', '1');
  el.setAttribute('aria-valuemax', String(count));
  const read = (s, i) =>
    Number.isFinite(s.values[i]) ? fmt(s.values[i], s.digits ?? precision) + ' ' + unit : '—';
  function describe() {
    el.setAttribute('aria-valuenow', String(current + 1));
    el.setAttribute(
      'aria-valuetext',
      [labels[current], ...series.map((s) => s.title + ' ' + read(s, current))].join('，'),
    );
  }
  function show(i) {
    current = Math.max(0, Math.min(count - 1, i));
    const x = xf(current);
    cursor.innerHTML =
      `<path d="M${x} ${t}V${h - b}" stroke="#7c9e8e" stroke-dasharray="3 3"/>` +
      series
        .filter((s) => Number.isFinite(s.values[current]))
        .map(
          (s) =>
            `<circle cx="${x}" cy="${yf(s.values[current])}" r="5" fill="${s.color}" stroke="white" stroke-width="2"/>`,
        )
        .join('');
    tip.innerHTML =
      `<b>${esc(labels[current])}</b>` +
      series
        .map(
          (s) =>
            `<div><i style="background:${s.color}"></i>${esc(s.title)}　${esc(read(s, current))}</div>`,
        )
        .join('');
    tip.hidden = false;
    tip.style.left =
      Math.max(0, Math.min(w - tip.offsetWidth, x > w / 2 ? x - tip.offsetWidth - 12 : x + 12)) + 'px';
    describe();
  }
  const hide = () => {
    tip.hidden = true;
    cursor.innerHTML = '';
  };
  el.onpointerdown = el.onpointermove = (e) => {
    const x = e.clientX - el.getBoundingClientRect().left;
    show(Math.round(((x - l) / inner) * (count - 1)));
  };
  el.onpointerleave = (e) => {
    if (e.pointerType !== 'touch') hide();
  };
  el.onblur = hide;
  el.onfocus = () => show(current);
  el.onkeydown = (e) => {
    const indices = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: count - 1 };
    if (Object.hasOwn(indices, e.key)) {
      e.preventDefault();
      show(indices[e.key]);
    }
    if (e.key === 'Escape') hide();
  };
  describe();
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
  const hero = pricingDesk.headline(greet, today) + '<div id="homeDesk"></div>';
  const peanutSummary = `<div class="sectionHead"><h2>粮油业务</h2>${link('nutProfit', '余货保本 ›', '', 'text')}</div><div class="metrics nutTotals">${stat('在库重量 · 斤', jin(t.qty)) + stat('库存成本 · 元', yuan(t.cost)) + stat('累计净销售额 · 元', yuan(t.revenue)) + stat('累计已实现利润 · 元', yuan(t.profit), t.profit < 0 ? 'neg' : 'pos')}</div>`;
  const shortcuts = [
    ['nuts', 'scale', '过磅收购', '记录车重、车皮、包数和扣重，收购时可直接新建客户。', '进入收购'],
    [
      'peanutStock',
      'boxes',
      '分级与出货',
      '可登记已有库存，按等级和去向跟踪每批余量及成本。',
      '查看批次',
    ],
    [
      'varieties',
      'wheat',
      '经营品类库',
      '按品类选择质检、等级与加工去向，也可添加店内专用名称。',
      '选择品类',
    ],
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
        (S.nutCount ? '' : box('已有库存可先到「分级与库存」登记期初。新货可按过磅或整件入库。')),
    );
    pricingDesk.mountHome();
    return;
  }
  content(`${hero}${peanutSummary}<div class="sectionHead"><h2>通用购销</h2>${onlyWrite(button('newDoc', '新增单据', 'plus', 'small'))}</div><div class="metrics">${cards}</div><div class="dashboardGrid">${panel('经营趋势', `<div class="chartlegend">${dot('#128761', '销售额')}${dot('#edaa40', '经营利润')}<span class="hint">单位 / 元</span></div><div class="chart" id="trend"></div>`, `<div id="trendTabs">${periodTabs()}</div>`, 'trends')}
 ${panel('库存构成', donut(), link('stock', '查看库存 ›', '', 'text muted'), 'inventoryPie')}
 ${panel('最近单据', table(['单据编号', '业务类型', '商品 / 用途', '数量 (kg)', '金额 (元)', '日期'], recent), link('ledger', '全部单据 ›', '', 'text muted'), 'recent')}
 ${panel('库存预警 ' + (warnings.length ? badge(warnings.length, 'amber') : ''), low || empty('暂无库存预警'), link('stock', '查看详情 ›', '', 'text muted'))}</div>`);
  pricingDesk.mountHome();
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

// 行情以整分或整手传入。统计和窗口均基于原值，曲线只负责展示。
function priceStudy(rows, field, divisor) {
  const valid = rows.filter((r) => Number.isFinite(r[field]));
  if (!valid.length) return null;
  const first = valid[0][field],
    last = valid.at(-1)[field];
  const min = valid.reduce((a, b) => (a[field] <= b[field] ? a : b));
  const max = valid.reduce((a, b) => (a[field] >= b[field] ? a : b));
  const avg = valid.reduce((n, r) => n + r[field], 0) / valid.length / divisor;
  const change = valid.length > 1 ? (last - first) / divisor : null;
  const pct = first !== 0 && change !== null ? ((last - first) * 100) / first : null;
  return { valid, min, max, avg, change, pct };
}
function movingFive(values) {
  return values.map((v, i) => {
    if (i < 4) return null;
    const window = values.slice(i - 4, i + 1);
    return window.every(Number.isFinite) ? window.reduce((n, x) => n + x, 0) / 5 : null;
  });
}
function mountPriceStudy(
  root,
  { id, title, monthTitle, history, months = [], fields, unit, focusDays, extras = [], preview = false },
) {
  const modes = months.length > 1;
  const batch = focusDays ? history.filter((r) => focusDays.has(r.day)) : [];
  const preferBatch = batch.length > 1 && batch.length < history.length;
  let period = preferBatch ? 'batch' : history.length > 30 && !focusDays ? '30' : 'all';
  let field = Object.keys(fields)[0],
    cross = modes && history.length === 1;
  let average = true;
  const choices = [
    ...(preferBatch ? [['batch', '本次导入']] : []),
    ...[7, 30, 90].filter((n) => history.length > n).map((n) => [String(n), '近 ' + n + ' 条']),
    ['all', '全部'],
  ];
  const switches = (key, entries, value) =>
    `<div class="bdSwitch">${entries.map(([k, t]) => `<button type="button" data-study="${key}" value="${esc(k)}" aria-pressed="${k === value}">${esc(t)}</button>`).join('')}</div>`;
  function draw() {
    const data = cross
      ? months
      : period === 'batch'
        ? batch
        : period === 'all'
          ? history
          : history.slice(-Number(period));
    const axis = (r) => (cross ? r.contract : r.day);
    const lots = field === 'volume' || field === 'interest';
    const divisor = lots ? 1 : 100,
      digits = lots ? 0 : 2,
      measure = lots ? '手' : unit;
    const stat = priceStudy(data, field, divisor);
    const metric = fields[field];
    const span = cross
      ? `${months[0].day} · ${data.length} 个交割月`
      : `${data[0].day}${data.length > 1 ? ' 至 ' + data.at(-1).day : ''} · ${data.length} 个报价日`;
    const header = `<div class="studyHead"><div><h2>${icon('trending-up', 20)}${esc(cross ? monthTitle : title)}${preview ? badge('查询预览', 'muted') : ''}</h2><p>${esc(span)}</p></div>
    ${
      modes
        ? switches(
            'mode',
            [
              ['time', '按日走势'],
              ['month', '同日跨月'],
            ],
            cross ? 'month' : 'time',
          )
        : ''
    }</div>`;
    const metrics =
      Object.keys(fields).length > 1 ? switches('field', Object.entries(fields), field) : '';
    const range =
      !cross && choices.length > 1
        ? `<select data-range aria-label="分析范围">${choices.map(([k, v]) => opt(k, v, period)).join('')}</select>`
        : '';
    const controls = metrics || range ? `<div class="studyTools">${metrics}${range}</div>` : '';
    const values = data.map((r) => r[field]);
    const series = [
      {
        title: metric,
        color: '#0b845e',
        digits,
        values: values.map((x) => (Number.isFinite(x) ? x / divisor : null)),
      },
    ];
    const mean5 = cross ? [] : movingFive(values);
    const hasMA = mean5.some(Number.isFinite) && !extras.length;
    if (hasMA && average)
      series.push({
        title: '5 日均线',
        color: '#cf8322',
        dash: true,
        digits: lots ? 1 : 3,
        values: mean5.map((x) => (x === null ? null : x / divisor)),
      });
    for (const [k, name, color] of extras)
      series.push({
        title: name,
        color,
        values: data.map((r) => (r[k] == null ? null : r[k] / divisor)),
      });
    const legend = `<div class="studyLegend">${series
      .filter((s) => !s.dash)
      .map((s) => dot(s.color, s.title))
      .join(
        '',
      )}${hasMA ? `<button type="button" data-study="average" aria-pressed="${average}" title="按当前范围内连续五条有效记录计算"><i></i>5 日均线</button>` : ''}<span>${esc(measure)}</span></div>`;
    if (!stat) {
      root.innerHTML =
        header +
        controls +
        noData(`暂无${metric}`, '当前范围内没有该指标的有效记录，请切换指标或扩大范围。');
      return;
    }
    const { valid, min, max, avg, change, pct } = stat;
    const start = axis(valid[0]),
      end = axis(valid.at(-1));
    const show = (n) => fmt(n, digits);
    const signed = (n, d) => (n == null ? '—' : (n > 0 ? '+' : '') + fmt(n, d));
    const cell = (k, v, desc, cls = '') =>
      `<div><span>${k}</span><strong class="${cls}">${v}</strong><small>${esc(desc)}</small></div>`;
    const changeText = change == null ? '样本不足' : pct == null ? '起点为零' : signed(pct, 2) + '%';
    const facts =
      cell(
        cross ? '远月 − 近月' : '区间变化',
        signed(change, digits),
        changeText,
        change > 0 ? 'czRise' : change < 0 ? 'czFall' : '',
      ) +
      cell('简单均值', fmt(avg, 2), `有效 ${valid.length} / ${data.length} 条`) +
      cell('最高' + metric, show(max[field] / divisor), axis(max)) +
      cell('最低' + metric, show(min[field] / divisor), axis(min));
    const zero = data.filter((r) => r.volume === 0).length;
    const notes = [];
    if (valid.length === 1) notes.push('仅 1 条有效记录，暂不计算涨跌。');
    else if (cross)
      notes.push(
        `以 ${start} 为基准，${end} 的${metric}${change === 0 ? '与其持平' : (change > 0 ? '高 ' : '低 ') + show(Math.abs(change)) + ' ' + measure}。`,
      );
    else {
      const changes = [];
      for (let i = 1; i < values.length; i++)
        if (Number.isFinite(values[i - 1]) && Number.isFinite(values[i]))
          changes.push(values[i] - values[i - 1]);
      if (changes.length)
        notes.push(
          `相邻${metric}对比，上升 ${changes.filter((x) => x > 0).length} 次，下降 ${changes.filter((x) => x < 0).length} 次，持平 ${changes.filter((x) => x === 0).length} 次。`,
        );
    }
    if (!cross && hasMA && average && Number.isFinite(mean5.at(-1))) {
      const diff = (values.at(-1) - mean5.at(-1)) / divisor;
      notes.push(
        `最后一天的${metric}${diff === 0 ? '与 5 日均线持平' : (diff > 0 ? '高于' : '低于') + ' 5 日均线 ' + fmt(Math.abs(diff), lots ? 1 : 3) + ' ' + measure}。`,
      );
    }
    if (zero) notes.push(`含 ${zero} 条零成交记录。`);
    if (data.length > valid.length) notes.push(`缺报 ${data.length - valid.length} 条，按空缺处理。`);
    const caption = cross
      ? '横轴为同一天的交割月份，按近月到远月排列。'
      : `按报价日排列，跳过未采集日。${hasMA && average ? '均线取图内最近 5 条完整记录的算术平均。' : ''}`;
    root.innerHTML =
      header +
      controls +
      `<div class="studyBody"><div>${legend}<div class="chart" id="${id}"></div></div>
    <div class="studySide"><div class="studyStats">${facts}</div><div class="studyReading"><b>${esc(metric)}分析 · ${esc(measure)}</b><p>${esc(notes.join(''))}</p></div></div></div>
    <div class="studyNote">${icon('info', 14)}<span>${esc(caption)}${valid.length > 1 ? '平滑连线仅辅助阅读，悬停或轻触查看原值。' : ''}</span></div>`;
    plotSeries($('#' + id, root), data.map(axis), series, measure, true);
  }
  root.onclick = (e) => {
    const b = e.target.closest('[data-study]');
    if (!b) return;
    if (b.dataset.study === 'mode') cross = b.value === 'month';
    if (b.dataset.study === 'field') field = b.value;
    if (b.dataset.study === 'average') average = !average;
    draw();
    $$('[data-study]', root)
      .find((x) => x.dataset.study === b.dataset.study && x.value === b.value)
      ?.focus({ preventScroll: true });
  };
  root.onchange = (e) => {
    if (!e.target.matches('[data-range]')) return;
    period = e.target.value;
    draw();
    $('[data-range]', root)?.focus({ preventScroll: true });
  };
  draw();
}
