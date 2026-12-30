// 大屏单独挂载和卸载。交易所文件只读预览，经营指标复用看板统计接口。
const ice = '#37e6ff',
  gold = '#ffcb74',
  mint = '#38ecc0',
  colors = [ice, '#4e8aff', gold, mint, '#998cff', '#ef8e6e'];
const beijing = () => new Date(Date.now() + 28800000).toISOString();
const num = (v, digits = 2) =>
  v == null ? '—' : Number(v).toLocaleString('zh-CN', { maximumFractionDigits: digits });
const wan = (v) => (v == null ? '—' : v > 0 && v < 100 ? '&lt;0.01' : fmt(v / 10000));
const iconBtn = (action, label, img) =>
  `<button class="hhIcon" data-do="${action}" title="${label}" aria-label="${label}">${img}</button>`;
const select = (k, label, options) =>
  `<label class="hhPick"><select aria-label="${label}" data-field="${k}">${options}</select>${icon('chevron-down', 13)}</label>`;
const choices = (k, label, values, current) =>
  select(k, label, values.map((v) => opt(v, v, current)).join(''));
const seg = (k, values, active) =>
  `<div class="hhToggle">${Object.entries(values)
    .map(([v, t]) => `<button data-do="${k}" data-v="${v}" aria-pressed="${active === v}">${t}</button>`)
    .join('')}</div>`;
const blank = (title, hint = '') =>
  `<div class="hhEmpty">${icon('package-open', 30)}<b>${esc(title)}</b><span>${esc(hint)}</span></div>`;
const key = (label, c) => `<span class="hhKey" style="--tone:${c}">${esc(label)}</span>`;
const panel = (area, title, extra, body) =>
  `<section class="hhPanel hh-${area}"><div class="hhHeader"><h2>${title}</h2><div class="hhExtra">${extra}</div></div>${body}</section>`;
const pick = (r) =>
  r.contract
    ? `data-do="contract" data-v="${esc(r.contract)}"`
    : `data-do="crop" data-v="${esc(r.name)}"`;
function fullIcon() {
  const on = !!document.fullscreenElement;
  return iconBtn(
    'full',
    on ? '退出全屏' : '进入全屏',
    `<svg class="ico" width="18" height="18" viewBox="0 0 24 24"><path d="${on ? 'M8 3v5H3m18 0h-5V3M3 16h5v5m8 0v-5h5' : 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6'}"/></svg>`,
  );
}
function shell() {
  return `<div class="hhMast"><svg class="hhWings" viewBox="0 0 1600 90" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="hhSky" x2="0" y2="1"><stop stop-color="#1c66a6" stop-opacity=".02"/><stop offset="1" stop-color="#0b81dd" stop-opacity=".32"/></linearGradient><linearGradient id="hhRay"><stop stop-color="#228aea" stop-opacity=".14"/><stop offset=".72" stop-color="#21c6fa"/><stop offset="1" stop-color="#74faff"/></linearGradient><g id="hhBeam"><path d="M0 70H448L469 49H516L552 85H800" fill="none" stroke="url(#hhRay)"/><path d="M0 75H453L473 55H507L541 89H650" fill="none" stroke="#1e89e7" opacity=".48"/><path d="M462 0L546 81H800V0" fill="url(#hhSky)"/><path d="M486 0L567 78H800" fill="none" stroke="url(#hhRay)" stroke-width="2"/><path d="M459 23L478 42H468L449 23Zm16 0 19 19h-10l-19-19Zm16 0 19 19h-10l-19-19Z" fill="#20dcff" opacity=".7"/><path d="M554 86H692" stroke="#35e4ff" stroke-width="3"/><path d="M574 72H757" stroke="#29ceff" stroke-opacity=".52" stroke-width="4" stroke-dasharray="1 4"/><circle cx="448" cy="70" r="3" fill="#8affff"/></g></defs><use href="#hhBeam"/><use href="#hhBeam" transform="translate(1600 0) scale(-1 1)"/></svg>
 <div class="hhNav"><a href="#board" class="hhIcon" aria-label="返回看板" title="返回看板">${icon('arrow-left')}</a>${seg('mode', { market: '市场全景', business: '经营分析' }, 'market')}</div>
 <h1>禾衡<span>·</span>粮油大数据中心</h1><div class="hhTools"><time></time>${iconBtn('refresh', '刷新数据', icon('refresh-cw', 17))}<div id="hhFull">${fullIcon()}</div></div></div>
 <div id="hhTiles"></div><div id="hhGrid"><div class="hhWaiting">正在读取粮油数据…</div></div><div id="hhFoot" role="status"></div>`;
}
function tile(name, tag, value, extra, plot = '', action = '', active = false, desc = '') {
  const el = action ? 'button' : 'div';
  return `<${el} class="hhTile" title="${esc(desc)}" ${action ? `${action} aria-pressed="${active}"` : ''}><div><b>${name}</b><small>${esc(tag)}</small></div><div><strong>${value}</strong>${extra}</div>${plot}</${el}>`;
}
function change(v, prev) {
  if (!prev || v == null) return '<span>—</span>';
  const d = (v / prev - 1) * 100;
  return `<span style="color:${d > 0 ? '#ff827c' : d < 0 ? mint : '#bcd2e6'}">${d > 0 ? '+' : ''}${fmt(d)}%</span>`;
}
function scene(label, controls, stats, note) {
  return panel(
    'scene',
    label,
    controls,
    `<div class="hhLandscape" aria-hidden="true"></div><div class="hhFigures">${stats.map(([title, value, detail]) => `<div title="${esc(detail || title)}"><small>${esc(title)}</small><strong>${value}</strong></div>`).join('')}</div><div class="hhScope" title="${esc(note)}">${esc(note)}</div>`,
  );
}
function rank(rows, format, action = 'crop') {
  if (!rows.length) return blank('暂无在库商品', '收购入库后展示库存成本');
  return `<div class="hhRank">${rows
    .slice(0, 6)
    .map(
      (r, i) =>
        `<button data-do="${action}" data-v="${esc(r.name)}" title="${esc(r.scope || r.label)}"><em>0${i + 1}</em><span>${esc(r.label)}</span><i><u style="width:${(r.value * 100) / rows[0].value}%"></u></i><b>${format(r.value)}</b></button>`,
    )
    .join('')}</div>`;
}
function ring(entries, unit, format, market) {
  const rows = entries.filter((r) => r.value > 0),
    total = rows.reduce((a, r) => a + r.value, 0);
  if (!total) return blank(market ? '该组暂无进口记录' : '暂无在库成本');
  if (rows.length > 6)
    rows.push({ label: '其他', value: rows.splice(5).reduce((a, r) => a + r.value, 0) });
  let pos = 0;
  const arcs = rows.map(({ value }, i) => {
    const len = (value / total) * 100,
      gap = rows.length === 1 ? 0 : Math.min(1, len * 0.13);
    const shape = `<circle cx="100" cy="100" r="77" stroke="${colors[i]}" pathLength="100" stroke-dasharray="${len - gap} ${100 - len + gap}" stroke-dashoffset="${-pos - gap / 2}"/>`;
    pos += len;
    return shape;
  });
  return `<div class="hhRing"><div class="hhWheel"><svg viewBox="0 0 200 200" fill="none" aria-hidden="true"><circle cx="100" cy="100" r="94" stroke="#4c9dbf" stroke-width="5" stroke-dasharray="1 5"/><circle cx="100" cy="100" r="61" stroke="#2390bf" stroke-opacity=".6"/><g stroke-width="18" transform="rotate(-90 100 100)">${arcs.join('')}</g></svg><div><b>${format(total)}</b><small>合计 · ${unit}</small></div></div><div class="hhShares">${rows
    .map((r, i) => {
      const el = market && r.name ? 'button' : 'div';
      return `<${el} ${el === 'button' ? pick(r) : ''} title="${esc(r.scope || r.label)} · ${format(r.value)} ${unit}">${key(r.label, colors[i])}<b>${r.value / total < 0.0005 ? '&lt;0.1' : fmt((r.value / total) * 100, 1)}%</b></${el}>`;
    })
    .join('')}</div></div>`;
}
// 按统计编码比较，避免商品名不同而重复计算同一组数据。
const read = (p, k, year) => {
  const v = (k === 'P' ? p.production[year] : p.flows[year]?.[k])?.[0];
  return v == null ? null : Number(v);
};
function annual(list, k, year) {
  const ids = new Set(),
    rows = [];
  for (const p of list) {
    const id = k === 'P' ? p.fao : p.hs;
    if (ids.has(id)) continue;
    ids.add(id);
    const scope = k === 'P' ? p.scope : p.trade;
    rows.push({
      name: p.name,
      label: k === 'P' ? scope : { 1201: '大豆', 100610: '稻谷', 100630: '大米' }[id] || p.name,
      scope,
      value: read(p, k, year),
      prior: read(p, k, year - 1),
    });
  }
  return rows.filter((r) => r.value != null).sort((a, b) => b.value - a.value);
}
function bars(rows, year) {
  const peak = Math.max(1, ...rows.flatMap((r) => [r.value, r.prior])) / 10000;
  const scale = 10 ** Math.floor(Math.log10(peak / 4)),
    step = Math.ceil(peak / (4 * scale)) * scale;
  return `<div class="hhBars"><div class="hhTicks">${[4, 3, 2, 1, 0].map((n) => `<i><span>${num(step * n, 4)}</span></i>`).join('')}</div><div class="hhColumns">${rows.map((r) => `<button ${pick(r)} aria-label="${esc(r.scope)}&#10;${year - 1} 年 ${wan(r.prior)} 万吨&#10;${year} 年 ${wan(r.value)} 万吨">${[r.prior, r.value].map((v) => (v == null ? '<i>—</i>' : `<i style="height:${v / (step * 400)}%"></i>`)).join('')}<span>${esc(r.label)}</span></button>`).join('')}</div></div>`;
}
const barKeys = (y) => `${key(y - 1, '#4989ff')}${key(y, ice)}<span>万吨</span>`;
const volumeSort = (a, b) =>
  (b.volume ?? -1) - (a.volume ?? -1) ||
  (b.interest ?? -1) - (a.interest ?? -1) ||
  a.contract.localeCompare(b.contract);
const cropOf = (r) => S.symbols[r.symbol][2].split(' ')[0];
function tape(rows, active) {
  return `<div class="hhTape"><div><span>合约</span><span>结算价</span><span>涨跌幅</span><span>成交量 / 手</span></div>${rows.map((r) => `<button ${pick(r)} aria-pressed="${r.contract === active}" title="${esc(S.symbols[r.symbol][1] + ' · ' + r.contract + ' · ' + r.source)}"><b>${esc(r.contract)}</b><span>${num(r.settle / 100)}</span>${change(r.settle, r.prev)}<span>${num(r.volume, 0)}</span></button>`).join('')}</div>`;
}
const historyOf = (records, row) =>
  records
    .filter((r) => r.contract === row.contract && r.source === row.source)
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(-90);
function line(title, controls, series, unit, info = '') {
  return panel(
    'line',
    title,
    controls,
    `<div class="hhLegend">${series.map((r) => key(r.title, r.color)).join('')}<span>${unit}</span><small>${esc(info)}</small></div><div class="chart" id="hhLine"></div>`,
  );
}
function marketView(b, state, records) {
  const all = b.benchmarks;
  const initial = records.find((r) => r.symbol === 'PK' && r.day === records[0].day) || records[0];
  const crop = all.find((p) => p.name === (state.crop || (initial && cropOf(initial)))) || all[0];
  const year = Number(Object.keys(crop.flows).sort().at(-1)),
    py = Number(Object.keys(crop.production).sort().at(-1));
  const group = (name) => all.filter((p) => bdFamily(p.name) === name);
  const day = records[0]?.day;
  const latest = records.filter((r) => r.day === day).sort(volumeSort);
  const primary = new Map();
  for (const r of latest) if (!primary.has(r.symbol)) primary.set(r.symbol, r);
  const hot = [...new Set(['PK', 'OI', 'RM', 'SR', 'AP', ...primary.keys()])]
    .map((k) => primary.get(k))
    .filter(Boolean)
    .slice(0, 5);
  // 保存的不同品类可能在不同交易日更新，图中单独列出该品类的最后交易日。
  const symbol = S.profiles[crop.name]?.direct;
  const lastDay = records.find((r) => r.symbol === symbol)?.day;
  const options = records.filter((r) => r.symbol === symbol && r.day === lastDay).sort(volumeSort);
  const selected = options.find((r) => r.contract === state.contract) || options[0];
  const prod = annual(all, 'P', py);
  const highlights = ['花生米', '黄豆', '油菜籽', '小麦', '玉米']
    .map((k) => prod.find((r) => r.name === k))
    .filter(Boolean);
  const tiles = hot.length
    ? hot
        .map((r, i) => {
          const arr = historyOf(records, r).map((x) => x.settle / 100);
          const color =
            r.prev && r.settle > r.prev ? '#ff837b' : r.prev && r.settle < r.prev ? mint : ice;
          return tile(
            esc(S.symbols[r.symbol][1]),
            r.contract,
            num(r.settle / 100),
            change(r.settle, r.prev),
            arr.length > 1 ? spark(arr, color, 'hh' + i) : '',
            pick(r),
            r.contract === selected?.contract,
            `${r.day} · ${r.source} · 结算价（元/吨）及较昨结涨跌幅`,
          );
        })
        .join('')
    : highlights
        .map((r) =>
          tile(
            esc(r.label),
            `${py} 产量`,
            wan(r.value),
            change(r.value, r.prior),
            '',
            pick(r),
            r.name === crop.name,
            '中国大陆产量（万吨）及同比变化',
          ),
        )
        .join('');
  const controls =
    choices(
      'crop',
      '供需品类',
      all.map((p) => p.name),
      crop.name,
    ) +
    `<button data-do="rotate" class="hhPlay" aria-pressed="${state.spin}" title="每 12 秒切换顶部品种">${state.spin ? 'Ⅱ 暂停' : '▷ 轮播'}</button>`;
  const metrics = [
    ['P', py, '大陆产量'],
    ['M', year, '进口量'],
    ['X', year, '出口量'],
  ].map(([k, y, title]) => {
    const v = read(crop, k, y),
      production = k === 'P';
    const flag = production ? crop.production[y]?.[1] !== 'A' : crop.flows[y]?.[k]?.[1];
    const note = production ? (flag ? ' · 非官方值' : '') : flag ? ' · 含估算净重' : '';
    return [
      `${y} ${title}`,
      wan(v),
      `${production ? crop.scope : crop.trade} · ${v == null ? '无记录' : num(v, 6) + ' 吨' + note}`,
    ];
  });
  const hero = scene(
    '中国供需 · 万吨',
    controls,
    metrics,
    `产量按${crop.scope}统计　/　进出口按${crop.trade}统计`,
  );
  const upperLeft = panel('rank', '大陆产量排名', `${py} 年 · 万吨`, rank(prod, wan));
  const lowerLeft = panel(
    'donut',
    '进口构成',
    `${year} 年` +
      choices('family', '进口分组', [...new Set(all.map((p) => bdFamily(p.name)))], state.family),
    ring(annual(group(state.family), 'M', year), '万吨', wan, true),
  );
  const upperRight = latest.some((r) => r.volume != null)
    ? panel(
        'tape',
        '合约成交排名',
        day,
        tape(latest.filter((r) => r.volume != null).slice(0, 6), selected?.contract),
      )
    : panel('tape', '进口量排名', `${year} 年 · 万吨`, rank(annual(all, 'M', year), wan));
  const lowerRight = panel(
    'bars',
    '出口量对比',
    barKeys(year),
    bars(annual(all, 'X', year).slice(0, 5), year),
  );
  let middle, plot;
  if (selected) {
    const sample = historyOf(records, selected),
      values = sample.map((r) => r.settle / 100);
    const series = [{ title: '结算价', color: ice, values }];
    if (values.length >= 5)
      series.push({ title: '5 期均线', color: gold, values: movingFive(values), dash: true });
    const choice = choices(
      'contract',
      '期货合约',
      options.map((r) => r.contract),
      selected.contract,
    );
    middle = line(
      `${esc(S.symbols[selected.symbol][1])}结算走势`,
      choice,
      series,
      '元/吨',
      `${lastDay !== day ? lastDay + ' · ' : ''}${selected.source} · ${values.length} 期`,
    );
    plot = [sample.map((r) => r.day), series, '元/吨', true];
  } else {
    const family = bdFamily(crop.name);
    const comparison = annual(group(family), 'P', py);
    middle = panel(
      'line',
      `${esc(family)}产量对比`,
      barKeys(py),
      bars(
        comparison.slice(0, 6).map((r) => ({ ...r, label: r.label.length > 5 ? r.name : r.label })),
        py,
      ),
    );
  }
  return {
    tiles,
    grid: hero + middle + upperLeft + lowerLeft + upperRight + lowerRight,
    plot,
    rotate: hot.length ? hot : highlights,
    day,
    crop: crop.name,
  };
}
function businessView(b, state) {
  const t = b.totals;
  const tiles = [
    ['净销售额', '元', t.revenue / 100, 'wallet'],
    ['已实现利润', '元', t.profit / 100, 'trending-up'],
    ['净进货', '斤', t.inbound / 1000, 'warehouse'],
    ['净出货', '斤', t.netSold / 1000, 'truck'],
    ['费用及报损', '元', t.expense / 100, 'coins'],
  ]
    .map(([name, unit, v, img]) =>
      tile(
        icon(img, 16) + name,
        unit,
        bdUnit(v, unit === '元' ? 2 : 3),
        '',
        '',
        '',
        false,
        num(v, 3) + ' ' + unit,
      ),
    )
    .join('');
  const period = select(
    'days',
    '经营日期',
    (state.days ? '' : opt('', '原看板区间', '')) +
      [7, 30, 90].map((v) => opt(v, `近 ${v} 天`, state.days)).join(''),
  );
  const hero = scene(
    '粮油库存',
    select('item', '经营品类', grainOpts(b.commodity, '全部品类')) + period,
    [
      ['期末库存 / 斤', bdUnit(t.qty / 1000, 3)],
      ['库存成本 / 元', bdUnit(t.cost / 100)],
      ['在库批次', num(t.lots)],
    ],
    `截至 ${b.end}　/　期间有效单据 ${b.count} 张`,
  );
  const upperLeft = panel(
    'rank',
    '库存成本排名',
    '元',
    rank(
      b.items
        .filter((x) => x.cost > 0)
        .map((x) => ({ label: x.name, name: x.name, value: x.cost / 100 })),
      (v) => bdUnit(v),
      'item',
    ),
  );
  const lowerLeft = panel(
    'donut',
    '在库成本构成',
    '按批次库龄',
    ring(
      bdAges.map((label, i) => ({ label, value: b.ages[i] / 100 })),
      '元',
      (v) => bdUnit(v),
    ),
  );
  const ageing = [
    ['已过期', (r) => r.left < 0],
    ['0 – 7 天', (r) => r.left >= 0 && r.left <= 7],
    ['8 – 30 天', (r) => r.left > 7],
  ];
  const counts = `<div class="hhCountdown">${ageing.map(([label, filter]) => `<div><b>${b.expiry.filter(filter).length}</b><small>${label}</small></div>`).join('')}</div>`;
  const upperRight = panel(
    'tape',
    '到期提醒',
    `30 天内及过期 · ${b.expiry.length} 批`,
    b.expiry.length
      ? `${counts}<div class="hhList hhAlerts" tabindex="0" aria-label="临期批次">${b.expiry.map((r) => `<div title="${esc(r.day + ' · ' + r.grade)}"><span>${esc(r.name)} #${r.lot}</span><b>${jin(r.qty)} 斤</b><em style="color:${r.left < 0 ? '#ff847f' : gold}">${r.left < 0 ? `已过期 ${-r.left} 天` : r.left ? `剩 ${r.left} 天` : b.end === beijing().slice(0, 10) ? '今日到期' : '截止日到期'}</em></div>`).join('')}</div>`
      : blank('暂无到期提醒', '仅检查已填写到期日的在库批次'),
  );
  const grades = state.split === 'grades',
    rows = grades
      ? b.grades.map((r) => [r.name + ' · ' + r.grade, jin(r.qty) + ' 斤'])
      : b.fees.filter(([, v]) => v).map(([label, v]) => [label, yuan(v) + ' 元']);
  const lowerRight = panel(
    'bars',
    grades ? '分级结存' : '费用明细',
    seg('split', { grades: '等级', fees: '费用' }, state.split),
    rows.length
      ? `<div class="hhList" tabindex="0" aria-label="分项记录">${rows.map(([label, v]) => `<div><span title="${esc(label)}">${esc(label)}</span><b>${v}</b></div>`).join('')}</div>`
      : blank(
          grades ? '暂无分级结存' : '暂无分项费用',
          grades ? '库存按品种和等级归集' : '按入库和当期费用分别列示',
        ),
  );
  const dates = [];
  for (let day = b.start; day <= b.end; day = shift(day, 1)) dates.push(day);
  const lookup = new Map(b.days.map((d) => [d.day, d]));
  const weight = state.trend === 'weight',
    unit = weight ? '斤' : '元';
  const series = (
    weight
      ? [
          ['inbound', '净进货'],
          ['netSold', '净出货'],
        ]
      : [
          ['revenue', '净销售额'],
          ['profit', '已实现利润'],
        ]
  ).map(([k, title], i) => ({
    title,
    color: i ? gold : ice,
    values: dates.map((d) => (lookup.get(d)?.[k] ?? 0) / (weight ? 1000 : 100)),
  }));
  const controls = seg('trend', { money: '金额', weight: '进出货' }, state.trend);
  const middle = b.days.length
    ? line('每日经营趋势', controls, series, unit, `${b.start} 至 ${b.end}`)
    : panel(
        'line',
        '每日经营趋势',
        controls,
        blank('所选期间暂无有效单据', '可切换品类或日期范围查看其他记录'),
      );
  return {
    tiles,
    grid: hero + middle + upperLeft + lowerLeft + upperRight + lowerRight,
    plot: b.days.length ? [dates, series, unit] : null,
  };
}
function fitNumbers(root) {
  const nodes = $$('.hhFigures strong,.hhTile strong,.hhWheel b,.hhRank b', root);
  for (const el of nodes) el.style.fontSize = '';
  // 较大金额、带小数的外部报价和窄屏数字按可用宽度缩放。
  for (const el of nodes) {
    const tile = el.closest('.hhTile');
    let room = tile
      ? tile.clientWidth - 2 * parseFloat(getComputedStyle(tile).paddingLeft)
      : el.closest('.hhWheel')
        ? el.closest('.hhWheel').clientWidth * 0.58
        : el.closest('.hhRank')
          ? el.clientWidth
          : el.parentElement.clientWidth - 6;
    if (tile && el.nextElementSibling)
      room -= el.nextElementSibling.offsetWidth + parseFloat(getComputedStyle(el.parentElement).gap);
    if (tile && $('.spark', tile)) room -= $('.spark', tile).getBoundingClientRect().width + 6;
    if (room > 0 && el.scrollWidth > room)
      el.style.fontSize = (parseFloat(getComputedStyle(el).fontSize) * room) / el.scrollWidth + 'px';
  }
}
export function startScreen(root, mode, period, item) {
  const state = {
    business: mode === 'business',
    item,
    days: period ? 0 : 30,
    crop: '',
    savedSource: '',
    contract: '',
    family: '食用油',
    split: 'grades',
    trend: 'money',
    spin: false,
    source: admin() && mode !== 'local' ? 'czce' : 'local',
  };
  root.innerHTML = shell();
  const controller = new AbortController(),
    { signal } = controller;
  const field = (q) => $(q, root);
  let board,
    official = [],
    local = [],
    view,
    sequence = 0,
    externalJob = null,
    boardError = '',
    quoteError = '',
    lastQuery = 0,
    busy = false,
    readAt = 0,
    spinAt = 0,
    localFailed = false;
  const exchangePeriod = 15 * 60 * 1000;
  const active = () => !signal.aborted && root.isConnected;
  const useOfficial = () => state.source === 'czce' && official.length > 0;
  // 同一合约可有多个已导入来源，整屏统一按所选来源过滤。
  const records = () => (useOfficial() ? official : local.filter((r) => r.source === state.savedSource));
  const marketHash = () => (state.source === 'local' ? '#screen/local' : '#screen');
  function foot() {
    const market = !state.business,
      day = view?.day;
    const text =
      boardError ||
      (busy
        ? '正在刷新数据'
        : market
          ? state.source === 'czce' && externalJob
            ? '正在读取郑商所日行情'
            : (state.source === 'czce' && quoteError) ||
              (localFailed && !useOfficial()
                ? '读取已存行情失败'
                : !day
                  ? '暂无合约行情 · 展示年度统计'
                  : '')
          : '');
    const date = day
      ? `${useOfficial() ? '郑商所' : '已存行情'} ${day} · 结算价 元/吨 · 较昨结`
      : '大陆产量 万吨 · 同比';
    const source =
      market && admin() ? seg('source', { czce: '郑商所', local: '已保存' }, state.source) : '';
    const saved =
      market && !useOfficial() && local.length
        ? choices(
            'savedSource',
            '已保存的行情来源',
            [...new Set(local.map((r) => r.source))],
            state.savedSource,
          )
        : '';
    const daily = market && records()[0];
    const original = daily?.url?.startsWith('https://www.czce.com.cn/cn/DFSStaticFiles/Future/')
      ? daily.url
      : czIndex;
    const link =
      market && (useOfficial() || daily?.source === '郑商所每日行情')
        ? `<a href="${esc(original)}" rel="noopener noreferrer" target="_blank">交易所原文 ${icon('external-link', 12)}</a>`
        : '';
    const status = !board
      ? ''
      : market
        ? date
        : `${board.start} 至 ${board.end} · ${esc(board.commodity || '全部粮油')} · ${board.commodity ? '单品未分摊公共费用' : '不含通用购销'}`;
    const info = market
      ? '年度统计 · FAOSTAT / UN Comtrade 含估算'
      : readAt
        ? `读取于 ${new Date(readAt + 28800000).toISOString().slice(11, 19)} · 每分钟刷新`
        : '';
    field('#hhFoot').innerHTML =
      `${source}${saved}<span class="hhStatus ${text ? 'hhNotice' : ''}">${text ? esc(text) + '　' : ''}${status}</span>${link}<span class="hhSource">${info}</span>`;
    field('[data-do=refresh]').classList.toggle(
      'hhBusy',
      busy || !!(market && state.source === 'czce' && externalJob),
    );
  }
  function render() {
    if (!active()) return;
    $$('[data-do=mode]', root).forEach((el) =>
      el.setAttribute('aria-pressed', el.dataset.v === (state.business ? 'business' : 'market')),
    );
    const tiles = field('#hhTiles'),
      grid = field('#hhGrid');
    if (!board) {
      tiles.innerHTML = '';
      grid.innerHTML = `<div class="hhWaiting">${esc(boardError || '正在读取粮油数据…')}</div>`;
      view = null;
      foot();
      return;
    }
    const focused = root.contains(document.activeElement) ? document.activeElement.dataset : null;
    view = state.business ? businessView(board, state) : marketView(board, state, records());
    tiles.innerHTML = view.tiles;
    grid.innerHTML = view.grid;
    fitNumbers(root);
    const highlight = field('.hhTile[aria-pressed=true]');
    if (highlight && tiles.scrollWidth > tiles.clientWidth)
      tiles.scrollLeft = highlight.offsetLeft - tiles.offsetLeft;
    if (view.plot) plotSeries(field('#hhLine'), ...view.plot);
    foot();
    if (focused?.field || focused?.do) {
      const matches = $$('[data-field],[data-do]', root).filter(
        (el) =>
          el.dataset.field === focused.field &&
          el.dataset.do === focused.do &&
          el.dataset.v === focused.v,
      );
      if (matches.length === 1) matches[0].focus({ preventScroll: true });
    }
  }
  async function exchange() {
    if (!admin() || state.business || state.source !== 'czce' || externalJob) return;
    const end = beijing().slice(0, 10);
    quoteError = '';
    lastQuery = Date.now();
    externalJob = api(
      'futures/czce?' + new URLSearchParams({ mode: 'range', start: shift(end, -13), end }),
    );
    foot();
    try {
      const data = await externalJob;
      official = data.records.filter(czEligible);
      if (!official.length) quoteError = '区间内无匹配合约';
    } catch {
      quoteError = official.length ? '郑商所刷新失败 · 沿用上次日行情' : '郑商所暂不可用';
    } finally {
      externalJob = null;
      if (active() && !state.business && state.source === 'czce') render();
    }
  }
  async function load(force = false) {
    const seq = ++sequence,
      market = !state.business;
    const end = beijing().slice(0, 10);
    const range = state.days ? { start: shift(end, 1 - state.days), end } : period;
    busy = true;
    boardError = '';
    foot();
    if (market) {
      if (force || Date.now() - lastQuery >= exchangePeriod || (!official.length && !quoteError))
        exchange();
      // 现有期现接口的品类参数只筛选现货和库存，futures 数组覆盖全部合约。
      api('futures?commodity=' + encodeURIComponent('花生米'))
        .then((data) => {
          if (!active() || seq !== sequence) return;
          local = data.futures;
          localFailed = false;
          if (!local.some((r) => r.source === state.savedSource))
            state.savedSource = local[0]?.source || '';
          if (!useOfficial() && !busy) render();
        })
        .catch(() => {
          if (active() && seq === sequence) {
            localFailed = true;
            foot();
          }
        });
    }
    try {
      const data = await api('board?' + new URLSearchParams({ ...range, commodity: state.item }));
      if (!active() || seq !== sequence) return;
      board = data;
      readAt = Date.now();
    } catch (e) {
      if (!active() || seq !== sequence) return;
      boardError = '看板读取失败 · ' + e.message;
      if (board?.commodity !== state.item || board?.start !== range.start || board?.end !== range.end)
        board = null;
    } finally {
      if (active() && seq === sequence) {
        busy = false;
        render();
      }
    }
  }
  function choose(row) {
    state.crop = row.contract ? cropOf(row) : row.name;
    state.contract = row.contract || '';
  }
  function changeField(k, v) {
    if (k === 'mode') {
      if (state.business === (v === 'business')) return;
      state.business = v === 'business';
      state.spin = false;
      history.replaceState(null, '', state.business ? '#screen/business' : marketHash());
      render();
      load();
      return;
    }
    if (k === 'source' || k === 'savedSource') {
      state[k] = v;
      state.crop = '';
      state.contract = '';
      state.spin = false;
      if (k === 'source') {
        if (v === 'czce' && quoteError) lastQuery = 0;
        history.replaceState(null, '', marketHash());
      }
      render();
      if (k === 'source') load();
      return;
    }
    if (k === 'rotate') {
      state.spin = !state.spin;
      spinAt = Date.now();
    } else if (k === 'contract' || k === 'crop') {
      state.spin = false;
      const row = k === 'contract' ? records().find((r) => r.contract === v) : { name: v };
      if (row) choose(row);
    } else if (k === 'days' || k === 'item') {
      state[k] = k === 'days' ? Number(v) : v;
      load();
      return;
    } else if (['trend', 'split', 'family'].includes(k)) state[k] = v;
    render();
  }
  root.addEventListener(
    'click',
    async (e) => {
      const el = e.target.closest('[data-do]');
      if (!el) return;
      const { do: k, v } = el.dataset;
      if (k === 'full') {
        try {
          if (document.fullscreenElement) await document.exitFullscreen();
          else await document.documentElement.requestFullscreen();
        } catch {
          toast('当前浏览器未允许全屏，可使用 F11 或浏览器的全屏菜单。');
        }
      } else if (k === 'refresh') {
        if (!busy) load(true);
      } else changeField(k, v);
    },
    { signal },
  );
  root.addEventListener(
    'change',
    (e) => {
      const el = e.target;
      if (el.dataset.field) changeField(el.dataset.field, el.value);
    },
    { signal },
  );
  window.addEventListener('resize', () => fitNumbers(root), { signal });
  document.addEventListener(
    'fullscreenchange',
    () => {
      if (active()) field('#hhFull').innerHTML = fullIcon();
    },
    { signal },
  );
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && !document.fullscreenElement && e.target.tagName !== 'SELECT')
        location.hash = 'board';
    },
    { signal },
  );
  function tick() {
    if (document.hidden || !active()) return;
    const clock = beijing();
    field('time').innerHTML =
      `<span>${clock.slice(0, 10).replaceAll('-', '.')}</span> ${clock.slice(11, 19)}`;
    if (
      !state.spin ||
      !view?.rotate?.length ||
      Date.now() - spinAt < 12000 ||
      field('select:focus') ||
      field('.chart:focus')
    )
      return;
    const list = view.rotate,
      idx = list.findIndex((r) => (r.contract ? cropOf(r) : r.name) === view.crop);
    choose(list[(idx + 1) % list.length]);
    spinAt = Date.now();
    render();
  }
  const timer = setInterval(tick, 1000),
    localTimer = setInterval(() => {
      if (document.hidden || busy) return;
      if (state.business || !useOfficial() || boardError) load();
      else if (Date.now() - lastQuery >= exchangePeriod) exchange();
    }, 60000);
  document.addEventListener(
    'visibilitychange',
    () => {
      if (!document.hidden) {
        tick();
        if (!busy && Date.now() - readAt >= 60000) load();
      }
    },
    { signal },
  );
  tick();
  load();
  return () => {
    controller.abort();
    clearInterval(timer);
    clearInterval(localTimer);
  };
}
