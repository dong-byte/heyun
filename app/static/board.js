'use strict';
// 账套筛选与年度资料的选择相互独立。切换账套日期只重算经营数据。
let boardPeriod = null;
const bdState = { family: '食用油', metric: 'M', trend: null, split: 'cost', view: null, focus: false };
const bdColors = ['#0e8966', '#e7aa45', '#5698ca', '#76be95', '#a18bcc', '#e58364', '#80adb4'];
const bdAges = ['0 – 7 天', '8 – 30 天', '31 – 90 天', '超过 90 天'];
const bdUnit = (v, d = 2) => (Math.abs(v) >= 1000000 ? fmt(v / 10000, 2) + '万' : fmt(v, d));
const bdSegments = (action, opts, current, cls = '') =>
  `<div class="bdSwitch ${cls}">${Object.entries(opts)
    .map(
      ([v, t]) =>
        `<button type="button" data-act="${action}" data-id="${esc(v)}" aria-pressed="${String(current) === v}">${esc(t)}</button>`,
    )
    .join('')}</div>`;
const bdIcon = (action, title, img) =>
  `<button type="button" class="bdIcon" data-act="${action}" title="${title}" aria-label="${title}">${img}</button>`;
const bdExpand = (on) =>
  bdIcon(
    'boardFocus',
    on ? '显示导航 (Esc)' : '隐藏导航',
    `<svg class="ico" width="17" height="17" viewBox="0 0 24 24"><path d="${on ? 'M8 3v5H3m18 0h-5V3M3 16h5v5m8 0v-5h5' : 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6'}"/></svg>`,
  );
const bdSelect = (label, name, opts, ico) =>
  `<label class="bdPick">${icon(ico, 16)}<select name="${name}" aria-label="${label}">${opts}</select>${icon('chevron-down', 14)}</label>`;
const bdKey = (color, label) => `<span><i style="background:${color}"></i>${esc(label)}</span>`;
function bdTools(b) {
  const n = (dat(b.end) - dat(b.start)) / 86400000 + 1;
  const dateLabel =
    b.start.replaceAll('-', '.') +
    ' – ' +
    (b.start.slice(0, 4) === b.end.slice(0, 4) ? b.end.slice(5) : b.end).replaceAll('-', '.');
  return `<div class="bdTop"><h1>数据看板</h1><form id="boardRange">${bdSelect('粮油品类', 'commodity', grainOpts(b.commodity, '全部品类'), 'wheat')}${bdSegments('boardQuick', { 7: '近7天', 30: '近30天', 90: '近90天' }, b.end === S.today ? n : 0)}${button('boardDates', dateLabel, 'calendar-days', 'bdDate')}</form><div class="bdTools"><div class="bdLaunch"><a href="#screen" data-act="enterScreen" title="打开数据大屏并请求全屏">${icon('chart-no-axes-combined', 16)}数据大屏</a><a href="#screen" target="_blank" rel="noopener" aria-label="在新标签页打开数据大屏" title="在新标签页打开数据大屏">${icon('external-link', 14)}</a></div>${bdIcon('refreshBoard', '刷新看板', icon('refresh-cw', 16))}${bdExpand(bdState.focus)}${button('boardCsv', '导出', 'download', 'primary')}</div></div>`;
}
function bdDelta(b, k) {
  const p = b.previous;
  if (!p || (k !== 'cost' && !p.active) || (k === 'cost' && p.cost === 0)) return '';
  const diff = b.totals[k] - p[k];
  const suffix = !diff
    ? '持平'
    : (diff > 0 ? '＋' : '−') +
      (p[k] > 0 ? fmt(Math.abs(diff / p[k]) * 100, 1) + '%' : '¥' + bdUnit(Math.abs(diff) / 100));
  const title = (k === 'cost' ? '期初库存成本' : `${p.start} 至 ${p.end}`) + '  ¥ ' + yuan(p[k]);
  return `<small class="bdDelta" title="${title}">${k === 'cost' ? '较期初' : '较上期'} ${suffix}</small>`;
}
function bdHero(b) {
  const t = b.totals;
  const stats = [
    ['revenue', '净销售额', 'wallet', '净出货 ' + jin(t.netSold) + ' 斤'],
    [
      'profit',
      '已实现利润',
      'trending-up',
      t.revenue > 0 ? '利润率 ' + fmt((t.profit / t.revenue) * 100) + '%' : '已扣费用及报损',
    ],
    ['cost', '期末库存成本', 'boxes', `${t.lots} 批 · ${jin(t.qty)} 斤`],
    ['expense', '费用及报损', 'coins', '已售成本 ¥ ' + yuan(t.cogs)],
  ];
  const total = b.general
    ? `<b>全店合计</b> <span>净销售 ¥ ${yuan(t.revenue + b.general.revenue)}</span><span>利润 ¥ ${yuan(t.profit + b.general.profit)}</span>${link('reports', '经营报表', 'arrow-right', 'text')}`
    : '单品利润未分摊公共费用';
  return `<section class="bdHero"><div class="bdStats">${stats.map(([k, label, ico, foot]) => `<div><div class="bdCaption">${icon(ico, 16)}${label} <small>元</small></div><strong title="${yuan(t[k])} 元">${bdUnit(t[k] / 100)}</strong><div class="bdBelow"><span>${foot}</span>${bdDelta(b, k)}</div></div>`).join('')}</div><div class="bdLine"><div>${icon('receipt-text', 15)}${esc(b.commodity || '粮油')} · ${b.count} 张有效单据</div>${total}${bdIcon('boardRules', '查看统计口径', icon('info', 15))}</div></section>`;
}
function bdRules(b) {
  const p = b.previous;
  modal(
    '经营指标口径',
    `<div class="bdRules"><p>按业务日期统计有效粮油单据，扣除对应退货，排除已冲销单据。库存、批次和库龄截至 ${b.end}。</p>${kv('净销售额', '出货收入 − 销售退回') + kv('已实现利润', '净销售额 − 已售成本 − 当期费用及报损') + kv('利润率', '已实现利润 ÷ 正净销售额')}<p>采购与加工中计入库存的费用随出货结转。单品利润未分摊全店公共费用。全店合计还包括通用购销。</p><h3>上期对比</h3><p>${p ? `${p.start} 至 ${p.end}，与所选区间天数相同。库存成本与期初比较。上期金额为零或负数时显示差额，无上期业务或无期初库存时省略对应比较。` : '上期超出账套支持的日期范围。'}</p>${p ? ['净销售额', '已实现利润', '期初库存成本', '费用及报损'].map((label, i) => kv(label, i === 2 || p.active ? '¥ ' + yuan(p[['revenue', 'profit', 'cost', 'expense'][i]]) : '无上期单据')).join('') : ''}</div>`,
  );
}
// 组合图的图例与圆环扇区共用选中项。只对有数值且为正的分项计算占比。
function bdRing(entries, caption, valueText, fmtValue, note) {
  const total = sumRows(entries, (x) => x.value);
  if (!total) return noData('没有可计算的占比', note);
  let pos = 0;
  const arcs = entries.map((r, i) => {
    const size = (r.value / total) * 100,
      gap = entries.length > 1 ? Math.min(0.65, size * 0.1) : 0;
    const arc = `<circle data-ring="${i}" cx="100" cy="100" r="80" pathLength="100" stroke="${bdColors[i]}" stroke-dasharray="${size - gap} ${100 - size + gap}" stroke-dashoffset="${-pos - gap / 2}"/>`;
    pos += size;
    return arc;
  });
  return `<div class="bdRingBox"><div class="bdWheel"><svg viewBox="0 0 200 200" aria-hidden="true"><g transform="rotate(-90 100 100)">${arcs.join('')}</g></svg><div><small>${esc(caption)}</small><b>${esc(valueText(total))}</b></div></div><div class="bdList">${entries.map((r, i) => `<button type="button" data-ring="${i}" title="${esc(r.label + ' · ' + fmtValue(r.value))}"><i style="background:${bdColors[i]}"></i><span>${esc(r.label)}</span><b>${r.value / total < 0.0005 ? '&lt;0.1' : fmt((r.value / total) * 100, 1)}%</b></button>`).join('')}</div></div><div class="bdFoot">${note}</div>`;
}
function bdWireRing(entries, fmtValue, open) {
  const ring = $('.bdRingBox');
  if (!ring) return;
  const center = $('.bdWheel div', ring),
    original = center.innerHTML;
  function mark(index) {
    $$('[data-ring]', ring).forEach((el) => el.classList.toggle('bdLit', el.dataset.ring === index));
    const row = entries[index];
    center.innerHTML = row
      ? `<small>${esc(row.label)}</small><b>${esc(fmtValue(row.value))}</b>`
      : original;
  }
  $$('[data-ring]', ring).forEach((el) => {
    const i = el.dataset.ring;
    el.onpointerenter = el.onfocus = () => mark(i);
    el.onpointerleave = el.onblur = () => mark(null);
    el.onclick = () => open(entries[i]);
  });
}
const bdFamily = (name) => {
  const f = S.profiles[name]?.family;
  return { 杂粮: '谷物', 副产品: '加工与副产品', 加工品: '加工与副产品' }[f] || f;
};
// 生产统计可能同时覆盖原粮和成品，比较各自的年度变化，不相加。
function bdGrowth(rows, year) {
  const values = rows
    .map((r, i) => ({
      i,
      label: r.label,
      change: r.prior && r.value != null ? 100 * (r.value / r.prior - 1) : null,
    }))
    .sort((a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity));
  const max = Math.max(0.01, ...values.map((x) => Math.abs(x.change || 0)));
  return `<div class="bdTitle"><h2>产量同比变化</h2><small>${year} 年</small></div><div class="bdGrowth">${values.map((x) => `<button type="button" data-growth="${x.i}"><span>${esc(x.label)}</span><i><em style="width:${(100 * Math.abs(x.change || 0)) / max}%;background:${x.change < 0 ? '#d49c43' : '#148b68'}"></em></i><b>${x.change == null ? '—' : (x.change > 0 ? '+' : '') + fmt(x.change) + '%'}</b></button>`).join('')}</div><div class="bdFoot">按生产统计编码去重 · 点击品名查看统计范围</div>`;
}
function bdMarket(b) {
  const { metric, family } = bdState;
  const prod = metric === 'P',
    title = { M: '进口量', X: '出口量', P: '产量' }[metric];
  const groups = [...new Set(b.benchmarks.map((p) => bdFamily(p.name)))];
  const group = b.benchmarks.filter((p) => bdFamily(p.name) === family);
  const code = (p) => (prod ? p.fao : p.hs);
  const years = [...new Set(group.flatMap((p) => Object.keys(prod ? p.production : p.flows)))]
    .sort()
    .slice(-2);
  const [before, now] = years;
  const read = (p, y) => (prod ? p.production[y] : p.flows[y]?.[metric]);
  const rows = group
    .filter((p, i) => group.findIndex((x) => code(x) === code(p)) === i)
    .map((p) => {
      const aliases = group.filter((x) => code(x) === code(p));
      const label =
        aliases.length === 1
          ? p.name
          : {
              1201: '大豆',
              236: '大豆',
              100610: '稻谷',
              27: '稻谷',
              100630: '大米',
              31: '大米',
              176: '干豆合计',
            }[code(p)] || p.name;
      const profile = aliases.find((x) => x.name === label) || p;
      const amount = (y) => (read(p, y)?.[0] == null ? null : Number(read(p, y)[0]));
      return {
        p: profile,
        label,
        prior: amount(before),
        value: amount(now),
        scope: prod ? p.scope : p.trade,
        aliases,
      };
    })
    .sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  const entries = rows.filter((x) => x.value > 0);
  const missing = rows.filter((x) => x.value == null).length;
  const source = prod ? '中国大陆 · FAOSTAT' : '中国 · UN Comtrade';
  const flags = rows.some((x) =>
    years.some((y) => (prod ? read(x.p, y)?.[1] !== 'A' : read(x.p, y)?.[1])),
  );
  const note = source + (flags ? (prod ? ' · 含非官方值' : ' · 含估算净重') : '') + ' · 点柱形查来源';
  const footer = `本组 ${rows.length - missing} 项有记录${missing ? '，' + missing + ' 项缺值未计入' : ''} · 已按 HS 编码去重`;
  const max = Math.max(0, ...rows.flatMap((r) => [r.prior, r.value])),
    scale = max >= 10000 ? 10000 : 1,
    unit = scale === 1 ? '吨' : '万吨';
  const high = max / scale / 4 || 1,
    pow = 10 ** Math.floor(Math.log10(high)),
    step = ([1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((i) => i * pow >= high) || 10) * pow;
  const fmtBar = (n) =>
    n === null
      ? '—'
      : n === 0
        ? '0'
        : n / scale < 0.01
          ? '&lt;0.01'
          : fmt(n / scale, n / scale >= 100 ? 1 : 2);
  const bar = (n, key) =>
    n == null
      ? `<i class="bdMissing" aria-label="无数据">–</i>`
      : `<i class="${key}" style="height:${(100 * n) / scale / (4 * step)}%">${key === 'bdCurrent' ? `<b>${fmtBar(n)}</b>` : ''}</i>`;
  const top = bdSegments('bdMetric', { M: '进口', X: '出口', P: '产量' }, metric);
  $('#bdContext').innerHTML =
    `<span>年度统计 · 与账套日期无关</span>${bdSelect('市场分组', 'marketGroup', groups.map((k) => opt(k, k, family)).join(''), 'list-filter')}`;
  if (admin())
    $('#bdContext').insertAdjacentHTML(
      'beforeend',
      link('czce', '郑商所日行情', 'trending-up', 'small czShortcut'),
    );
  $('[name=marketGroup]').onchange = (e) => {
    bdState.family = e.target.value;
    bdMarket(b);
  };
  $('#bdCharts').innerHTML =
    `<section class="card bdPlot"><div class="bdTitle"><h2>${esc(family)}${title}对比</h2>${top}</div><div class="bdLegend">${bdKey('#b8dfcf', before + ' 年') + bdKey('#118362', now + ' 年')}<small>单位 · ${unit}</small></div>
 <div class="bdBars"><div class="bdGrid">${[0, 1, 2, 3, 4].map((i) => `<div style="bottom:${i * 25}%"><span>${+(i * step).toPrecision(5)}</span></div>`).join('')}</div>
 ${rows.map((r, i) => `<button data-bar="${i}" type="button" aria-label="${esc(r.label + '，' + before + '年 ' + vol(r.prior) + '，' + now + '年 ' + vol(r.value) + '，查看来源')}">${bar(r.prior, 'bdPrior') + bar(r.value, 'bdCurrent')}<span>${esc(r.label)}</span></button>`).join('')}<div class="bdPopup" hidden></div></div><div class="bdFoot">${note}</div></section>
 <section class="card bdShare">${prod ? bdGrowth(rows, now) : `<div class="bdTitle"><h2>${title}构成</h2><small>${now} 年 · ${esc(family)}</small></div>${bdRing(entries, '组内合计 / ' + unit, (v) => fmt(v / scale, v / scale >= 1000 ? 1 : 2), vol, footer)}`}</section>`;
  function inspect(r) {
    modal(
      `${r.label} · 年度统计口径`,
      supplyData(r.p) +
        `<div class="bdSources">${r.aliases.map((p) => link('chain/' + encodeURIComponent(p.name), esc(p.name) + '产业链', 'arrow-right', 'soft')).join('')}</div>`,
      true,
    );
  }
  $$('[data-growth]').forEach((el) => (el.onclick = () => inspect(rows[+el.dataset.growth])));
  bdWireRing(entries, vol, inspect);
  const popup = $('.bdPopup');
  $$('[data-bar]').forEach((el, i) => {
    const r = rows[i];
    el.onclick = () => inspect(r);
    el.onpointerenter = el.onfocus = () => {
      popup.innerHTML = `<b>${esc(r.scope)}</b>${years
        .map((y) => {
          const a = read(r.p, y);
          return `<span>${y}　${a ? vol(a[0]) + (prod ? ' · ' + flagName[a[1]] : a[1] ? ' · 估算' : '') : '未提供'}</span>`;
        })
        .join(
          '',
        )}<span>${r.value !== null && r.prior ? yearChange(String(r.value), r.prior) : '缺少可比值'}</span>`;
      popup.hidden = false;
      const x = el.offsetLeft + el.offsetWidth / 2;
      popup.style.left =
        Math.max(
          0,
          Math.min(el.parentElement.clientWidth - popup.offsetWidth, x - popup.offsetWidth / 2),
        ) + 'px';
    };
    el.onpointerleave = el.onblur = () => {
      popup.hidden = true;
    };
  });
}
function bdBusiness(b) {
  const t = b.totals,
    days = [];
  for (let day = b.start; day <= b.end; day = shift(day, 1)) days.push(day);
  const matched = Object.fromEntries(b.days.map((d) => [d.day, d]));
  const mode = bdState.trend || (b.days.some((x) => x.revenue || x.profit) ? 'cash' : 'weight');
  const weight = mode === 'weight',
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
  ).map(([k, title], i) => {
    let total = 0;
    return {
      title,
      color: bdColors[i],
      values: days.map((day) => {
        const v = matched[day]?.[k] ?? 0;
        total += v;
        return (mode === 'total' ? total : v) / (weight ? 1000 : 100);
      }),
    };
  });
  const parts = bdState.split;
  const fee = parts === 'fees';
  const entries = (
    parts === 'age'
      ? bdAges.map((label, i) => ({ label, value: b.ages[i] }))
      : fee
        ? b.fees.map(([label, value]) => ({ label, value }))
        : b.items.map((x) => ({ label: x.name, value: x.cost }))
  ).filter((x) => x.value > 0);
  if (entries.length > 6)
    entries.push({
      label: fee ? '其他费用' : '其他品类',
      value: sumRows(entries.splice(5), (x) => x.value),
    });
  const fmtMoney = (v) => '¥ ' + bdUnit(v / 100);
  const hasActivity = b.days.length > 0;
  const chart = !hasActivity
    ? noData(
        '区间内暂无粮油单据',
        '调整日期或记录一笔实际业务。',
        onlyWrite(link('nuts', '粮油收购', 'scale', 'small')),
      )
    : days.length === 1
      ? `<div class="bdOne">${series.map((s) => kv(s.title, fmt(s.values[0], weight ? 3 : 2) + ' ' + unit)).join('')}</div>`
      : `<div class="chart" id="grainTrend"></div>`;
  const note = fee
    ? '含入库费用和当期费用，点击查看明细'
    : parts === 'age'
      ? '按批次形成日计算，点击查看库龄分布'
      : '按期末库存成本计算，点击查看品类明细';
  $('#bdContext').innerHTML =
    `<span>${esc(b.commodity || '全部品类')} · ${days.length} 天</span>${b.expiry.length ? button('bdDetail', '到期提醒 ' + b.expiry.length, 'bell', 'small bdWarn', 'expiry') : link('peanutStock', '当前库存', 'boxes', 'small')}`;
  $('#bdCharts').innerHTML =
    `<section class="card bdPlot"><div class="bdTitle"><h2>经营趋势</h2>${bdSegments('bdTrend', { cash: '销售利润', weight: '进出货', total: '累计' }, mode)}</div><div class="bdLegend">${series.map((s) => bdKey(s.color, s.title)).join('')}<small>单位 · ${unit}</small></div>${chart}<div class="bdFoot">${mode === 'total' ? '从区间首日逐日累计' : '按日汇总 · 已扣对应退货'} · ${b.count} 张有效单据</div></section>
 <section class="card bdShare"><div class="bdTitle"><h2>${fee ? '费用构成' : '库存资金占用'}</h2>${bdSegments('bdSplit', { cost: '品类', age: '库龄', fees: '费用' }, parts)}</div>${entries.length ? bdRing(entries, fee ? '分项费用 / 元' : '库存成本 / 元', (v) => bdUnit(v / 100), fmtMoney, note) : noData(fee ? '暂无分项费用' : '暂无库存成本', fee ? '填报费用后可查看各项占比。' : `截至 ${b.end} · 在库 ${t.lots} 批`, link('peanutStock', '查看库存', 'boxes', 'small'))}</section>`;
  if ($('#grainTrend'))
    plotSeries(
      $('#grainTrend'),
      days.map((x) => x.slice(5)),
      series,
      unit,
    );
  bdWireRing(entries, fmtMoney, (r) =>
    actions.bdDetail(fee ? 'process' : parts === 'age' ? 'age' : 'items', null, r.label),
  );
}
function bdDetails(b) {
  const t = b.totals;
  const age = bars(
    bdAges.map((label, i) => [label, b.ages[i]]),
    true,
  );
  const process =
    kv('净进货 / 净出货', jin(t.inbound) + ' / ' + jin(t.netSold) + ' 斤') +
    kv('投入加工 / 产出', jin(t.processing) + ' / ' + jin(t.yieldQty) + ' 斤') +
    (!b.commodity && t.processing
      ? kv(
          '工序合计损耗 / 损耗率',
          jin(t.processing - t.yieldQty) +
            ' 斤 · ' +
            fmt(((t.processing - t.yieldQty) / t.processing) * 100) +
            '%',
        )
      : '') +
    kv('销售退回', jin(t.returned) + ' 斤');
  const tabs = {
    items: '品类明细',
    grades: '分级结存',
    age: '库龄分布',
    process: '加工与费用',
    expiry: '到期提醒' + (b.expiry.length ? ` (${b.expiry.length})` : ''),
  };
  const noEntries = `<div class="bdBlank">${icon('clipboard-list', 25)}<div><b>所选范围暂无粮油经营记录</b><p>收购、加工和出货后，这里将按品类核算利润与库存。</p></div>${onlyWrite(link('nuts', '记录收购', 'plus', 'soft'))}</div>`;
  return `<section class="card bdDetailBox"><div class="bdTabs">${bdSegments('bdDetail', tabs, 'items', 'bdUnder')}${link('nutProfit', '保本分析', 'calculator', 'text')}</div>
 <div data-detail="items"><div id="gRows">${b.items.length ? '' : noEntries}</div>${b.items.length ? '<p class="hint">金额为元，重量为斤。净进货和净出货已扣退货，单品利润不分摊公共费用。点品名查看当前余货保本。</p>' : ''}</div>
 <div data-detail="grades" hidden><div id="gGrades"></div></div>
 <div data-detail="age" hidden><h3>库存成本（元） · 按批次形成日</h3>${age}</div>
 <div data-detail="process" hidden><div class="grid2"><div><h3>加工与退货</h3>${process}<p class="hint">各道工序独立累计。跨品类加工按各自产出与投料列示，单品不计算合计损耗。</p></div><div><h3>各项费用（元）</h3>${bars(b.fees)}<p class="hint">入库费用随库存结转。报损与退货成本差额计入当期，未列入分项费用。</p></div></div></div>
 <div data-detail="expiry" hidden><div id="bdExpiry">${b.expiry.length ? '' : noData('暂无到期提醒', '仅检查填有到期日、已过期或 30 天内到期的在库批次。')}</div></div></section>`;
}
function bdTables(b, preferred) {
  if (b.items.length) {
    const items = [...b.items].sort(
      (a, c) => Number(c.name === preferred) - Number(a.name === preferred),
    );
    bindPages(
      items,
      [
        '经营品类',
        '净进货',
        '净出货',
        '净销售额',
        '已售成本',
        '费用及报损',
        '利润',
        '利润率',
        '期末库存',
        '库存成本',
        '最长库龄',
      ],
      (x) =>
        tr(
          x.name === '全店公共费用' ? esc(x.name) : button('boardProfit', x.name, '', 'text', x.name),
          jin(x.inbound),
          jin(x.netSold),
          yuan(x.revenue),
          yuan(x.cogs),
          yuan(x.expense),
          cash(x.profit),
          val(x.margin, '%'),
          jin(x.qty),
          yuan(x.cost),
          x.lots ? x.oldest + ' 天' : '—',
        ),
      $('#gRows'),
    );

    if (preferred)
      $$('#gRows tbody tr')
        .find((row) => row.cells[0]?.textContent === preferred)
        ?.classList.add('bdMatch');
  }
  bindPages(
    b.grades,
    ['品类', '规格与等级', '结存 (斤)', '平均成本 (元/斤)', '成本金额 (元)'],
    (x) => tr(esc(x.name), esc(x.grade), jin(x.qty), fmt((x.cost * 10) / x.qty, 4), yuan(x.cost)),
    $('#gGrades'),
  );

  if (b.expiry.length)
    bindPages(
      b.expiry,
      ['批号与品类', '结存 (斤)', '到期日', '距期末'],
      (x) =>
        tr(
          `B${x.lot} · ${esc(x.name)}<p>${esc(x.grade)}</p>`,
          jin(x.qty),
          x.day,
          badge(
            x.left < 0 ? `已过 ${-x.left} 天` : x.left === 0 ? '当日到期' : `剩 ${x.left} 天`,
            x.left <= 0 ? 'red' : 'amber',
          ),
        ),
      $('#bdExpiry'),
    );
}
function bdDraw(b) {
  const mode = bdState.view || (b.items.length ? 'business' : 'market');
  $('#bdHead').innerHTML =
    bdSegments('bdView', { business: '经营分析', market: '年度市场' }, mode, 'bdUnder') +
    '<div id="bdContext"></div>';
  if (mode === 'market') bdMarket(b);
  else bdBusiness(b);
}
pages.board = async () => {
  const range = boardPeriod || { start: shift(S.today, -29), end: S.today },
    params = { ...range, commodity: grainChoice };
  const seq = routeSeq;
  const b = await api('board?' + new URLSearchParams(params));
  if (seq !== routeSeq) return;
  if (b.commodity !== bdState.lastItem) {
    bdState.lastItem = b.commodity;
    const family = bdFamily(b.commodity);
    if (family && b.benchmarks.some((p) => bdFamily(p.name) === family)) bdState.family = family;
  }
  content(
    `<div id="boardRoot" class="${bdState.focus ? 'bdFocus' : ''}">${bdTools(b) + bdHero(b)}<div id="bdHead"></div><div id="bdCharts"></div>${bdDetails(b)}</div>`,
  );
  bdTables(b);
  bdDraw(b);
  $('.bdLaunch a').addEventListener('click', (e) => {
    if (
      !e.ctrlKey &&
      !e.metaKey &&
      !e.shiftKey &&
      !e.altKey &&
      document.fullscreenEnabled &&
      !document.fullscreenElement
    ) {
      document.documentElement
        .requestFullscreen()
        .catch(() => toast('请点大屏右上角的全屏按钮，或用浏览器全屏。'));
    }
  });
  const f = $('#boardRange');
  const apply = (start, end) => {
    if (start > end || (dat(end) - dat(start)) / 86400000 > 365)
      throw new Error('日期需按先后顺序排列，最多 366 天');
    boardPeriod = { start, end };
    grainChoice = f.elements.commodity.value;
    return route();
  };
  f.elements.commodity.onchange = () => apply(b.start, b.end);
  Object.assign(actions, {
    refreshBoard: () => apply(b.start, b.end),
    boardRules: () => bdRules(b),
    boardQuick: (n) => apply(shift(S.today, 1 - n), S.today),
    boardCsv: () => api('board/export', params, true),
    boardDates: () =>
      formModal(
        '选择经营日期',
        dateInput('开始日期', 'start', b.start) +
          dateInput('结束日期', 'end', b.end) +
          '<p class="hint">最长 366 天。年度市场使用固定统计年份。</p>',
        ({ start, end }) => apply(start, end),
        '查询',
      ),
    boardFocus: () => {
      bdState.focus = !bdState.focus;
      $('#boardRoot').classList.toggle('bdFocus', bdState.focus);
      $('[data-act=boardFocus]').outerHTML = bdExpand(bdState.focus);
      window.scrollTo(0, 0);
    },
    bdView: (id) => {
      bdState.view = id;
      bdDraw(b);
    },
    bdMetric: (id) => {
      bdState.metric = id;
      bdMarket(b);
    },
    bdTrend: (id) => {
      bdState.trend = id;
      bdBusiness(b);
    },
    bdSplit: (id) => {
      bdState.split = id;
      bdBusiness(b);
    },
    bdDetail: (id, el, preferred) => {
      if (id === 'items') bdTables(b, preferred);
      $$('[data-detail]').forEach((node) => (node.hidden = node.dataset.detail !== id));
      $$('.bdTabs [data-act=bdDetail]').forEach((node) =>
        node.setAttribute('aria-pressed', String(node.dataset.id === id)),
      );
      if (!el?.closest('.bdTabs')) $('.bdDetailBox').scrollIntoView({ block: 'nearest' });
    },
  });
};
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !dialog.open && $('#boardRoot.bdFocus')) actions.boardFocus();
});
window.addEventListener('hashchange', () => {
  bdState.focus = false;
  bdState.view = null;
});
actions.boardProfit = (name) => {
  grainChoice = name;
  location.hash = 'nutProfit';
};

// 仅从大屏路由加载专用样式和脚本，冷启动时等待样式就绪再测量图表。
let stopScreen, screenStyles;
function loadScreenStyles() {
  if (!screenStyles)
    screenStyles = new Promise((resolve, reject) => {
      const sheet = document.createElement('link');
      sheet.rel = 'stylesheet';
      sheet.href = '/static/screen.css';
      sheet.onload = resolve;
      sheet.onerror = () => {
        sheet.remove();
        screenStyles = null;
        reject(new Error('大屏样式加载失败'));
      };
      document.head.append(sheet);
    });
  return screenStyles;
}
pages.screen = async (mode) => {
  const root = $('#hhScreen');
  try {
    const [{ startScreen }] = await Promise.all([import('./screen.js'), loadScreenStyles()]);
    if (root?.isConnected) stopScreen = startScreen(root, mode, boardPeriod, grainChoice);
  } catch (err) {
    if (root?.isConnected)
      root.innerHTML = `<div class="hhLoading">大屏加载失败，请刷新重试。 ${link('board', '返回看板', 'arrow-left')}</div>`;
    console.error(err);
  }
};
