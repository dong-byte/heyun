// 数量、成本、价格按输入单位传给服务端。输入时的出成提示仅用于核对重量。
const units = { 斤: 1, 公斤: 2, 吨: 2000 };
const modes = { direct: '直接销售', rate: '按出成比例', weight: '按各档重量' };
const read = (el, k) => $(`[name="${k}"]`, el);
const valOf = (el, k) => read(el, k).value;
const digits = (el, k, zero = false) => {
  let n = valOf(el, k).trim();
  if (!n && zero) return '0';
  if (n.startsWith('.')) n = '0' + n;
  if (n.startsWith('-.')) n = '-0' + n.slice(1);
  if (/e/i.test(n) && Number.isFinite(+n)) n = (+n).toFixed(11).replace(/\.?0+$/, '');
  return n;
};
const decimal = (v, n = 6) =>
  v == null ? '—' : Number(v).toLocaleString('zh-CN', { maximumFractionDigits: n });
const wt = (q) => `${decimal(q, 7)} 斤 · ${decimal(q / 2000, 9)} 吨`;
const pct = (v) => (v == null ? '—' : decimal(v) + '%');
const numeric = (label, k, unit = '', v = '', step = '.01', extra = 'min="0"', required = false) =>
  field(
    label,
    k,
    v,
    'number',
    `step="${step}" ${extra} inputmode="decimal" ${required ? 'required placeholder="请填写"' : 'placeholder="0"'}`,
    unit,
  );
const unitSelect = (label, k, v) =>
  select(
    label,
    k,
    Object.keys(units)
      .map((u) => opt(u, (k === 'priceUnit' ? '元/' : '') + u, v))
      .join(''),
    `data-prev="${v}"`,
  );
const cmd = (k, name, ic = '', cls = '') =>
  `<button class="btn ${cls}" type="button" data-rv="${k}">${ic ? icon(ic, 15) : ''}${name}</button>`;
const unitLabel = (el, k, v) => {
  const wrap = read(el, k).closest('.inputbox');
  $('i', wrap).textContent = v;
};
const position = (x) => (x ? 'B' + x.id : '');
const priceFields = (p = {}) =>
  unitSelect('报价单位', 'priceUnit', p.priceUnit || '斤') +
  numeric('试售单价', 'price', '元/' + (p.priceUnit || '斤'), p.price ?? '', '.0001', 'min="0"', true) +
  numeric('单位销售变费', 'unitFee', '元/' + (p.priceUnit || '斤'), p.unitFee || '', '.0001');
const measure = (u) => ({ 斤: '.001', 公斤: '.0005', 吨: '.0000005' })[u];
function outputRow(commodity, mode, u, part = {}) {
  const ratio = mode === 'rate';
  return `<div class="rvPart"><div class="rvLine">${select('产出品类', 'product', outputOpts(part.product || commodity))}${field('等级 / 规格', 'grade', part.grade, 'text', 'required maxlength="48" placeholder="实际档位" list="rvSpecs"')}${field('用途 / 去向', 'destination', part.destination, 'text', 'maxlength="36" placeholder="选填" list="rvUses"')}${numeric(ratio ? '占原料投入' : '该档净重', 'share', ratio ? '%' : u, part.share ?? '', ratio ? '.000001' : measure(u), ratio ? 'min=".000001" max="100"' : `min="${measure(u)}"`, true)}${priceFields(part)}${cmd('drop', '移除', 'x', 'text')}</div><div class="rvLineFoot"><span></span><b class="rvComputed"></b></div></div>`;
}
function lotBox(id, x, p, initial) {
  const name = x?.commodity || p.commodity || initial;
  const u = p.weightUnit || '斤';
  const mode = p.mode || (x ? 'direct' : 'rate');
  const head = x
    ? `<div class="rvIdentity"><b>${position(x)} · ${esc(name)} · ${esc(x.grade)}</b>${badge(x.raw ? '原料' : '成品', x.raw ? 'amber' : 'green')}<span>${esc(x.destination)}　${wt(x.qty / 1000)}　成本 ¥ ${yuan(x.cost)}</span></div>`
    : `<div class="rvIdentity"><b>试算批 ${id}</b><span>按实际净重和到仓成本填写</span></div>`;
  const base = x
    ? ''
    : `<div class="rvBase">${select('原料品类', 'commodity', grainOpts(name))}${field('品种', 'variety', p.variety, 'text', 'maxlength="32" placeholder="选填"')}${field('原料等级', 'grade', p.grade, 'text', 'maxlength="48" placeholder="选填"')}${numeric('原料净重', 'qty', u, p.qty ?? '', measure(u), `min="${measure(u)}"`, true)}${select('成本口径', 'costMode', opt('unit', '到仓单价', p.costMode) + opt('total', '本批总成本', p.costMode))}${numeric('成本金额', 'purchase', p.costMode === 'total' ? '元' : '元/' + u, p.purchase ?? '', p.costMode === 'total' ? '.01' : '.000001', 'min="0"', true)}</div>`;
  const parts = p.parts || (mode === 'direct' ? [] : [{}, {}]);
  return `<article class="rvLot" data-lot="${id}" data-name="${esc(name)}">
 <div class="rvHead">${head}<div class="actions">${cmd('history', '历史出成', 'history', 'small')}${x ? '' : cmd('removeLot', '移除本批', 'x', 'text')}</div></div>
 <div class="rvSetup">${select(
   '计价方式',
   'mode',
   Object.entries(modes)
     .map(([k, v]) => opt(k, v, mode))
     .join(''),
   `data-prev="${mode}"`,
 )}${unitSelect(x ? '各档重量单位' : '投入与各档重量单位', 'weightUnit', u)}${numeric('本批追加费', 'batchFee', '元', p.batchFee || '')}<p class="rvHint">分选、加工、运输等按批计费。已入账的费用请勿再填。</p></div>${base}
 <fieldset class="rvDirect"><div class="rvDirectGrid">${numeric('预计损耗率', 'loss', '%', p.loss || '', '.01', 'min="0" max="100"')}${priceFields(p)}</div><p class="rvBasis">${esc(p.basis || '按原料等级直接销售，单位销售变费按可售量计算。')}</p></fieldset>
 <fieldset class="rvSplit"><div class="rvPartTop"><h3>各档出成与报价</h3><span class="rvBalance"></span>${cmd('add', '增加档位', 'plus', 'small soft')}</div><div class="rvParts">${parts.map((part) => outputRow(name, mode, u, part)).join('')}</div>
 <div class="rvPartBottom"><p>各档按原料投入计算，未列的余量全部计入损耗。可出售的碎料、副产品请单列一档。</p><label class="rvCheck"><input type="checkbox" name="stress" ${p.shift ? 'checked' : ''}>试算档位变化</label></div>
 <div class="rvLimit rvComputed"></div><fieldset class="rvStress"><div class="rvShift">${select('转出档位', 'from', '')}${select('转入档位', 'to', '')}${numeric('占原料投入', 'points', '个百分点', p.shift?.points ?? '', '.000001', 'min=".000001" max="100"', true)}<p class="rvHint">从一档转到另一档，保持总出成和各档报价不变。</p></div><div class="rvShiftAnswer rvComputed"></div></fieldset>
 </fieldset><div class="rvLotResult rvComputed"></div></article>`;
}
function refreshTargets(lot, shift) {
  const labels = $$('.rvPart', lot).map(
    (el, i) => `${i + 1} · ${valOf(el, 'grade') || valOf(el, 'product')}`,
  );
  for (const k of ['from', 'to']) {
    const sel = read(lot, k),
      idx = shift?.[k] ?? (sel.value === '' ? (k === 'to' ? 1 : 0) : +sel.value);
    sel.innerHTML = labels.map((v, i) => opt(i, v, idx)).join('');
  }
}
function toggleLot(lot, shift) {
  const direct = valOf(lot, 'mode') === 'direct';
  if (!direct && !$('.rvPart', lot)) {
    $('.rvParts', lot).innerHTML = [0, 1]
      .map(() => outputRow(lot.dataset.name, valOf(lot, 'mode'), valOf(lot, 'weightUnit')))
      .join('');
  }
  for (const [selector, hide] of [
    ['.rvDirect', !direct],
    ['.rvSplit', direct],
    ['.rvStress', !read(lot, 'stress').checked],
  ]) {
    const node = $(selector, lot);
    node.hidden = node.disabled = hide;
  }
  const hideUnit = lot.dataset.book && valOf(lot, 'mode') !== 'weight';
  read(lot, 'weightUnit').closest('label').hidden = !!hideUnit;
  refreshTargets(lot, shift);
}
function balance(lot, stock) {
  const mode = valOf(lot, 'mode');
  if (mode === 'direct') return;
  const unit = valOf(lot, 'weightUnit'),
    w = stock ? stock.qty / 1000 : +valOf(lot, 'qty') * units[unit];
  let sum = 0;
  for (const el of $$('.rvPart', lot)) {
    const share = +valOf(el, 'share');
    const amount = mode === 'rate' ? (w * share) / 100 : share * units[unit];
    sum += mode === 'rate' ? share : amount;
    $('.rvLineFoot span', el).textContent = !share
      ? ''
      : mode === 'rate'
        ? w
          ? wt(amount)
          : '待填投入净重'
        : w
          ? `占投入 ${pct((amount * 100) / w)} · ${wt(amount)}`
          : wt(amount);
  }
  const pctOut = mode === 'rate' ? sum : w ? (sum / w) * 100 : null;
  const b = $('.rvBalance', lot);
  b.classList.toggle('neg', pctOut > 100 + 1e-9);
  b.textContent = !sum
    ? '待填写各档出成'
    : pctOut == null
      ? '待填投入净重'
      : pctOut > 100 + 1e-9
        ? `出成 ${pct(pctOut)}，超出投入`
        : `合计 ${pct(pctOut)}　损耗 ${pct(Math.max(0, 100 - pctOut))}${w ? ' · ' + decimal(Math.max(0, w * (1 - pctOut / 100)), 6) + ' 斤' : ''}`;
}
function planFor(lot, x) {
  const mode = valOf(lot, 'mode');
  const p = { mode, weightUnit: valOf(lot, 'weightUnit'), batchFee: digits(lot, 'batchFee', true) };
  if (x) Object.assign(p, { qty: x.qty, cost: x.cost });
  else
    for (const k of ['commodity', 'variety', 'grade', 'qty', 'costMode', 'purchase'])
      p[k] = ['qty', 'purchase'].includes(k) ? digits(lot, k) : valOf(lot, k).trim();
  const pricing = (el) => ({
    priceUnit: valOf(el, 'priceUnit'),
    price: digits(el, 'price'),
    unitFee: digits(el, 'unitFee', true),
  });
  if (mode === 'direct')
    return { ...p, loss: digits(lot, 'loss', true), ...pricing($('.rvDirect', lot)) };
  p.parts = $$('.rvPart', lot).map((el) => ({
    product: valOf(el, 'product'),
    grade: valOf(el, 'grade').trim(),
    destination: valOf(el, 'destination').trim(),
    share: digits(el, 'share'),
    ...pricing(el),
  }));
  if (read(lot, 'stress').checked)
    p.shift = { from: +valOf(lot, 'from'), to: +valOf(lot, 'to'), points: digits(lot, 'points') };
  return p;
}
function convert(input, factor, places) {
  if (!input.value) return;
  const value = +input.value * factor,
    rounded = +value.toFixed(places);
  if (Math.abs(rounded - value) > 1e-9) {
    input.value = '';
    toast('换算后超出输入精度，请按新单位重新填写。', true);
    return;
  }
  input.value = String(rounded);
}
function changeUnits(lot, control, x) {
  const u = control.value,
    old = control.dataset.prev;
  control.dataset.prev = u;
  if (control.name === 'priceUnit') {
    const row = control.closest('.rvPart,.rvDirect');
    for (const k of ['price', 'unitFee']) {
      convert(read(row, k), units[u] / units[old], 4);
      unitLabel(row, k, '元/' + u);
    }
    return;
  }
  const mode = valOf(lot, 'mode'),
    wUnit = valOf(lot, 'weightUnit');
  if (control.name === 'weightUnit' && !x) {
    const qty = read(lot, 'qty');
    convert(qty, units[old] / units[u], 7);
    qty.step = qty.min = measure(u);
    unitLabel(lot, 'qty', u);
    if (valOf(lot, 'costMode') === 'unit') {
      convert(read(lot, 'purchase'), units[u] / units[old], 6);
      unitLabel(lot, 'purchase', '元/' + u);
    }
  }
  if (control.name === 'costMode') {
    const el = read(lot, 'purchase'),
      q = +valOf(lot, 'qty');
    if (q > 0) convert(el, u === 'unit' ? 1 / q : q, u === 'unit' ? 6 : 2);
    else el.value = '';
    el.step = u === 'unit' ? '.000001' : '.01';
    unitLabel(lot, 'purchase', u === 'unit' ? '元/' + wUnit : '元');
    return;
  }
  const edit = read(lot, 'mode'),
    prev = lot.dataset.shares || 'rate';
  if (mode === 'direct') {
    if (control.name === 'weightUnit' && prev === 'weight') {
      for (const row of $$('.rvPart', lot)) convert(read(row, 'share'), units[old] / units[u], 7);
    }
    return;
  }
  const q = x ? x.qty / 1000 / units[wUnit] : +valOf(lot, 'qty');
  for (const row of $$('.rvPart', lot)) {
    const field = read(row, 'share');
    if (control.name === 'weightUnit' && prev === 'weight') convert(field, units[old] / units[u], 7);
    if (prev !== mode) {
      if (q > 0) convert(field, mode === 'rate' ? 100 / q : q / 100, mode === 'rate' ? 6 : 7);
      else if (field.value) {
        field.value = '';
        toast('请先填写原料净重，再按新口径填写出成。');
      }
    }
    field.step = field.min = mode === 'rate' ? '.000001' : measure(wUnit);
    field.max = mode === 'rate' ? '100' : '';
    $('span', field.closest('label')).textContent = mode === 'rate' ? '占原料投入' : '该档净重';
    unitLabel(row, 'share', mode === 'rate' ? '%' : wUnit);
  }
  lot.dataset.shares = edit.value;
}
async function showHistory(lot, stock, onChange) {
  const name = lot.dataset.name;
  const groups = await api('nuts/yields?' + new URLSearchParams({ commodity: name }));
  if (!lot.isConnected || name !== lot.dataset.name) return;
  const grade = stock?.spec || valOf(lot, 'grade'),
    variety = stock?.variety ?? valOf(lot, 'variety');
  const matches = (g) => (!grade || grade === g.grade) && (!variety || variety === g.variety);
  groups.sort((a, b) => Number(matches(b)) - Number(matches(a)));
  modal(
    name + ' · 历史出成',
    box(
      '按同品种、原料等级和工序归集，以累计投入重量加权。已排除冲销和混合规格投入。套用将替换本批档位，报价需重新核对填写。',
    ) +
      (groups.length
        ? groups
            .map(
              (g, i) =>
                `<div class="rvHistory"><div class="rvHead"><b>${esc([g.variety, g.grade, g.process].filter(Boolean).join(' · '))}</b>${matches(g) ? '' : badge('与当前规格不同', 'amber')}</div><p>${g.first} 至 ${g.last} · ${g.count} 单 · 投入 ${wt(g.input / 1000)} · 出成 ${pct(g.rate)}</p>${g.parts.map((p) => kv(esc([p.product, p.grade, p.destination].filter(Boolean).join(' · ')), `${jin(p.qty)} 斤 · ${pct(p.share)}`)).join('')}${g.usable ? `<button class="btn primary small" type="button" data-take="${i}">套用此组比例</button>` : box('分档过多或占比太小，请手工合并后录入。')}</div>`,
            )
            .join('')
        : empty('该品类还没有可用的分级加工单。可按现场取样手工填写出成。')),
  );
  for (const b of $$('[data-take]', dialog))
    b.onclick = () => {
      const g = groups[+b.dataset.take];
      const mode = read(lot, 'mode');
      mode.value = mode.dataset.prev = lot.dataset.shares = 'rate';
      $('.rvParts', lot).innerHTML = g.parts.map((p) => outputRow(name, 'rate', '斤', p)).join('');
      read(lot, 'stress').checked = false;
      toggleLot(lot);
      closeModal();
      onChange();
    };
}
const ratePrice = (x, ton, k) => (x[k] == null ? '—' : ton ? fmt(x[k + 'Ton']) : x[k]);
const monetary = (v) => (v == null ? '—' : '¥ ' + yuan(v));
function report(r, form, ton) {
  const u = ton ? '吨' : '斤',
    price = (x, k) => ratePrice(x, ton, k);
  const volume = (w) => decimal(+w / (ton ? 2000 : 1), ton ? 9 : 7);
  const spot = (n) => (n == null ? '—' : fmt(n * (ton ? 2000 : 1), ton ? 2 : 4));
  const tile = (title, v, note) => `<div><span>${title}</span><strong>${v}</strong><p>${note}</p></div>`;
  $('#scenarioFacts').innerHTML =
    `<section class="scenarioStrip">${tile('余货净回收 · 元', yuan(r.net), '预计收入 ' + monetary(r.projected))}${tile('累计保本均价 · 元/' + u, price(r, 'base'), '余货自身保本 ' + price(r, 'increment'))}${tile('售完后累计利润 · 元', yuan(r.expected), r.shortfall ? '保本还差 ' + monetary(r.shortfall) : '已覆盖累计成本')}${tile('目标均价 · 元/' + u, price(r, 'goal'), r.gap ? '距目标还差 ' + monetary(r.gap) : '已达到目标利润')}</section>`;
  $('#rvJump').hidden = false;
  const lotPrefix = r.source === 'manual' ? '试算批 ' : 'B';
  for (const x of r.lots) {
    const el = $(`[data-lot="${x.lot}"]`, form);
    $('.rvLotResult', el).innerHTML =
      `<span>投入 ${wt(x.qty / 1000)}</span><span>出成 ${pct(x.rate)} · 可售 ${volume(x.available)} ${u}</span><span>扣本批费用后 <b>${monetary(x.net)}</b></span><span>本批贡献 ${cash(x.contribution)} 元</span>`;
    if (x.mode !== 'direct')
      $$('.rvPart', el).forEach((row, i) => {
        const v = x.parts[i];
        $('.rvComputed', row).textContent =
          `收入 ${monetary(v.revenue)}　每投入${u}贡献 ${spot(v.perInput)} 元（扣变费后）　该行保本 / 达标 ${price(v, 'floor')} / ${price(v, 'target')} 元/${u}`;
      });
    if (x.limit) {
      const lim = x.limit,
        high = x.parts[lim.high - 1],
        low = x.parts[lim.low - 1];
      const band = (k) => (lim[k] == null ? '不可达' : pct(lim[k]));
      $('.rvLimit', el).innerHTML =
        `<div><b>${icon('scale', 16)}高净价档出成临界点</b><span>档 ${lim.high} · ${esc(high.grade)} 当前占原料 <strong>${pct(lim.rate)}</strong></span></div><div><span>理论保本下限 <strong>${band('base')}</strong></span><span>理论达标下限 <strong>${band('goal')}</strong></span></div><p>仅在档 ${lim.low}（${esc(low.grade)}）与档 ${lim.high}（${esc(high.grade)}）之间调整，其他档位和损耗不变。由低净价档向高净价档转入原料的 1 个百分点，预计增利 ${fmt(lim.changePerPoint)} 元。</p>`;
    }
    if (x.shift)
      $('.rvShiftAnswer', el).innerHTML =
        `转移 ${wt(x.shift.qty)}，本批贡献变化 ${cash(x.shift.delta)} 元。`;
  }
  const chart = r.grades
    .map(
      (g, i) =>
        `<div class="rvMixRow"><div><b>${esc([g.product, g.variety, g.grade].filter(Boolean).join(' · '))}</b><p>${esc(g.destination || '未指定用途')} · ${g.count} 条</p></div><div class="rvBarPair">${[
          ['可售量', g.share],
          ['销售额', g.valueShare],
        ]
          .map(
            ([k, n]) =>
              `<div><small>${k}</small><span><i style="width:${Math.min(100, +n)}%"></i></span><b>${pct(n)}</b></div>`,
          )
          .join(
            '',
          )}</div><div><b>${volume(g.available)} ${u}</b><p>均价 ${spot(g.avg)} 元/${u}</p></div><div><b>${monetary(g.revenue)}</b><p>扣变费后 ${monetary(g.net)}</p></div><div><b>${price(g, 'floor')} / ${price(g, 'target')}</b><p>保本 / 达标 · 元/${u}</p></div></div>`,
    )
    .join('');
  const scenario = r.lots.some((x) => x.shift)
    ? `<div class="rvStressTotal">${icon('chart-line', 18)}<b>转级后累计利润 ${cash(r.shiftProfit)} 元</b><span>相对当前方案变化 ${cash(r.shiftDelta)} 元，已合并所有勾选的转级。下列估值仍按原方案。</span></div>`
    : '';
  const detail =
    kv('原料投入', wt(r.qty / 1000)) +
    kv('预计可售', wt(r.available)) +
    kv('损耗 / 综合出成', volume(r.waste) + ' ' + u + ' / ' + pct(r.yieldRate)) +
    kv('可售货加权均价', spot(r.average) + ' 元/' + u) +
    kv('每投入一' + u + '净回收', spot(r.netUnit) + ' 元') +
    kv('累计保本所需余货销售额', monetary(r.need));
  const cost =
    kv('预计总收入', monetary(r.projected)) +
    kv('减　各档销售变费', monetary(r.salesFees)) +
    kv('减　各批追加费及公共后续费', monetary(r.batchFees) + ' + ' + monetary(r.extra)) +
    kv('减　投入总成本', monetary(r.cost)) +
    kv('加　已实现利润', monetary(r.profit)) +
    kv('预计累计利润', cash(r.expected) + ' 元');
  $('#rvValuation').innerHTML =
    scenario +
    `<section class="card rvMix"><div class="rvHead"><h2>${icon('chart-column', 19)}分品级估值</h2><span>${r.lots.length} 批 · ${r.grades.length} 组 · 可售 ${wt(r.available)}</span></div>${chart}<p class="hint">按产出品类、品种、等级和用途合并。售价按可售重量加权。各组保本价均假设其他组按原价卖出，不能同时套用。无可售量时不报单价。</p></section>` +
    `<div class="grid2 nutBottom">${panel('重量和单价', detail) + panel('累计利润核对 · 元', cost)}</div>`;
  $('#rvSummary').innerHTML =
    `<div class="rvHead"><h3>各批保本与最高到仓成本</h3><span>单价单位为元/${u}</span></div>` +
    table(
      [
        '批号 / 规格',
        '投入成本（元）',
        '销售收入（元）',
        '本批贡献（元）',
        '本批保本 / 达标售价',
        '保本 / 达标成本上限',
      ],
      r.lots.map((x) =>
        tr(
          lotPrefix + x.lot + ' · ' + esc(x.commodity) + ' · ' + esc(x.grade),
          yuan(x.cost),
          yuan(x.revenue),
          cash(x.contribution),
          price(x, 'floor') + ' / ' + price(x, 'target'),
          [
            x.ceiling == null ? '不可达' : price(x, 'ceiling'),
            x.goalCeiling == null ? '不可达' : price(x, 'goalCeiling'),
          ].join(' / '),
        ),
      ),
    ) +
    `<p class="hint">本批贡献已扣本批成本、销售变费和追加费，公共费用只在合计时扣一次。售价以该批可售量为分母，成本上限以原料投入量为分母。每列只改变当前批，其他批的数量、成本和售价保持不变。不可达表示零成本购入仍不够。</p>`;
}
function bookBasis(stock, docs) {
  const sales = new Map();
  for (const doc of docs) {
    if (doc.kind !== 'sell' || doc.reversed) continue;
    for (const line of doc.lines) {
      const prior = sales.get(line.lot);
      if (line.left > 0 && (!prior || doc.day > prior.day))
        sales.set(line.lot, { price: line.price, day: doc.day });
    }
  }
  return new Map(
    stock.map((x) => {
      const sale = sales.get(x.id);
      return [
        x.id,
        {
          price: sale?.price ?? x.unit,
          basis: sale
            ? `初值按本批 ${sale.day} 的有效出货价，请核对当前行情。`
            : '本批无有效出货价，初值为账面单位成本。请按实际报价修改。',
        },
      ];
    }),
  );
}
function ledgerFooter(t, docs) {
  const fees = {};
  for (const d of docs.filter((x) => !x.reversed))
    for (const [key, v] of Object.entries(d.data.fees)) {
      const name = (['buy', 'sort'].includes(d.kind) ? '入库 · ' : '当期 · ') + key;
      fees[name] = (fees[name] || 0) + v;
    }
  return `<div class="grid2 nutBottom">${
    panel(
      '账面累计 · 元',
      kv('累计净销售额', yuan(t.revenue)) +
        kv('已售成本', yuan(t.cogs)) +
        kv('当期费用及报损', yuan(t.expense)) +
        kv('累计已实现利润', cash(t.profit)) +
        kv('余货成本', yuan(t.cost)),
    ) +
    panel(
      '已入账费用',
      Object.entries(fees)
        .map(([k, v]) => kv(esc(k), yuan(v) + ' 元'))
        .join('') +
        `<p class="hint">入库费用随库存结转。上述费用已在成本或利润中体现，不再填入后续费用。</p>`,
    )
  }</div>`;
}
let remembered;
export async function show(id, name) {
  const standalone = id === 'manual';
  const choice = grainChoice;
  const selected = decodeURIComponent(name || '');
  const initial = Object.hasOwn(S.profiles, selected) ? selected : grainCurrent();
  const fromHome = standalone && S.gradeDraft?.commodity === initial ? S.gradeDraft : null;
  S.gradeDraft = null;
  const data = standalone ? null : await api('nuts?commodity=' + encodeURIComponent(choice));
  if (data) N = data;
  const manual = standalone || !data.stock.length;
  const stock = new Map((data?.stock || []).map((x) => [x.id, x]));
  const defaults = manual ? new Map() : bookBasis(data.stock, data.docs);
  const t = data?.totals;
  const key = standalone ? 'draft/' + initial : 'stock/' + choice;
  const signature = JSON.stringify([
    t?.profit,
    ...Array.from(stock.values(), (x) => [x.id, x.qty, x.cost]),
  ]);
  const cache =
    !fromHome && remembered?.key === key && remembered.signature === signature ? remembered : null;
  const prefix = manual
    ? '按原料净重、各档出成和销售报价核算，独立试算不写入库存。'
    : '按现有余货全部处置测算，保留已售利润、退货和费用，不再假设后续补货。';
  const intro = manual
    ? standalone
      ? fromHome
        ? '已带入首页净重和到仓单价。请分别核对各档出成、售价和费用，单批试算的其他参数未沿用。'
        : '独立试算只使用下方输入，已实现利润可填负数。'
      : '所选范围暂无余货。下方可直接做独立试算，不带入原账的成本和利润。'
    : choice
      ? '单品只计已归属的费用，未分摊的全店公共费用另计。'
      : '已合并全部粮油品类和公共费用。综合均价只用于金额核对，具体售价请看各档。';
  const overview = manual
    ? ''
    : `<div class="rvAccount"><span>结存 <b>${wt(t.qty / 1000)}</b></span><span>在库成本 <b>${monetary(t.cost)}</b></span><span>已实现利润 ${cash(t.profit)} 元</span></div>`;
  const mark = manual ? '独立试算' : '账面余货';
  const values = cache?.payload || {};
  const hints = (k) =>
    [...new Set(grainProfiles().flatMap((p) => p[k] || []))]
      .map((v) => `<option value="${esc(v)}"></option>`)
      .join('');
  content(
    titleBar(
      '余货保本与分级出成',
      prefix,
      button('askNut', '带入助手', 'sparkles') +
        button('exportNutPlan', '导出试算', 'download', 'primary'),
    ) +
      `<div class="rvSwitch"><div class="tabs">${link('nutProfit', '账面余货', 'boxes', standalone ? '' : 'active')}${link('nutProfit/manual', '独立试算', 'calculator', standalone ? 'active' : '')}</div>${standalone ? link('peanutStock', '分级与库存', 'boxes', 'text') : grainBar()}</div>` +
      `<div class="rvOverview">${badge(mark, manual ? 'blue' : 'green')}<span>${intro}</span>${overview}</div>` +
      `<div id="rvToolbar"><h2>${icon('scale', 19)}估值与保本</h2><div class="actions"><button type="button" id="rvJump" hidden>查看各档估值 ↓</button><span>结果单位</span><div class="tabs"><button type="button" data-u="斤" class="active">斤</button><button type="button" data-u="吨">吨</button></div></div></div><div id="scenarioFacts" aria-live="polite"></div>` +
      `<form id="nutSim" class="card"><div class="rvHead"><h2>${icon('sliders-horizontal', 19)}分批计价与出成</h2><div class="actions">${button('resetNut', '恢复初值', 'rotate-ccw', 'small')}${manual ? cmd('addLot', '增加批次', 'plus', 'small soft') : ''}</div></div>
 <div class="rvCommon">${manual ? numeric('已实现利润', 'realized', '元', values.realized ?? '', '.01', '') : ''}${numeric('公共后续费用', 'future', '元', values.future ?? '')}${numeric('目标累计利润', 'target', '元', values.target ?? '')}<p class="rvHint">1 吨 = 1,000 公斤 = 2,000 斤。单价随所选报价单位换算，结果单位可以单独切换。</p></div><datalist id="rvSpecs">${hints('grades')}</datalist><datalist id="rvUses">${hints('use')}</datalist><div id="rvLots"></div>
 <div class="rvFoot"><span id="rvError" role="alert"></span>${manual ? cmd('addLot', '增加批次', 'plus', 'text') : ''}<button type="submit" class="btn primary">${icon('calculator', 16)}核对试算</button></div><div id="rvSummary"></div></form>
 <div id="rvValuation"></div>` +
      `<details class="card rvFormula"><summary>查看计算口径和边界</summary><p>各档可售量 = 原料净重 × 该档出成比例，或直接填写净重。损耗 = 原料投入 − 所有产出。出成以同一批原料为基数。分选后无法出售的部分按损耗处理，可出售的低价货仍需单列。</p><p>余货净回收 = 各档预计销售收入之和 − 各档销售变费 − 批次追加费 − 公共后续费。预计累计利润 = 已实现利润 + 净回收 − 余货账面成本。收入和销售变费逐行取到分。</p><p>累计保本均价 =（余货成本 + 后续各项费用 − 已实现利润）÷ 总可售量，最低为零。余货自身保本不抵扣已实现利润。假设全部可售货物按输入价格售完，保本价按斤向上取四位、按吨向上取两位，并核对分行结算尾差。成本上限向下取整。</p><p>按用途、品种和等级分组。不同品类一起测算时，累计利润会在各批之间抵扣。转级按原料投入的百分点调整，只改变两档重量与对应销售变费。理论临界点默认取净价最高与最低的两档，勾选转级后使用指定的两档。按扣除销售变费后的价差线性反推，不含这两档逐行结算时的分位舍入差异。价格、出成和去向均需按实际核对，试算不产生收购、加工或销售记录。</p></details>` +
      (data ? ledgerFooter(t, data.docs) : ''),
  );
  if (!standalone) wireGrain();
  const form = $('#nutSim'),
    list = $('#rvLots'),
    error = $('#rvError');
  let nextId = 0,
    rev = 0,
    timer,
    latest = null,
    response = null,
    ton = cache?.ton || false;
  function add(id, p = {}) {
    const x = stock.get(+id);
    nextId = Math.max(nextId, +id);
    list.insertAdjacentHTML('beforeend', lotBox(id, x, p, initial));
    const el = list.lastElementChild;
    el.dataset.shares = p.mode === 'weight' ? 'weight' : 'rate';
    if (x) el.dataset.book = '1';
    toggleLot(el, p.shift);
    balance(el, x);
    return el;
  }
  if (manual) {
    if (values.plans) for (const [k, p] of Object.entries(values.plans)) add(k, p);
    else add(1, fromHome || {});
  } else for (const [k, p] of defaults) add(k, { ...p, ...values.plans?.[k] });
  const activate = () =>
    $$('#rvToolbar [data-u]').forEach((b) => {
      b.classList.toggle('active', (b.dataset.u === '吨') === ton);
      b.setAttribute('aria-pressed', b.classList.contains('active'));
    });
  activate();
  $('#rvJump').onclick = () => $('#rvValuation').scrollIntoView({ block: 'start', behavior: 'smooth' });
  for (const b of $$('#rvToolbar [data-u]'))
    b.onclick = () => {
      ton = b.dataset.u === '吨';
      activate();
      if (response) {
        report(response, form, ton);
        remembered.ton = ton;
      }
    };
  const status = (message, bad = false) => {
    $('#scenarioFacts').innerHTML =
      `<div class="rvBlank ${bad ? 'warn' : ''}">${icon('calculator', 20)}<span>${esc(message)}</span></div>`;
    error.textContent = bad ? message : '';
  };
  function invalidate() {
    rev++;
    clearTimeout(timer);
    response = latest = null;
    $('#rvJump').hidden = true;
    remembered = null;
    for (const el of $$('.rvComputed,#rvSummary,#rvValuation')) el.innerHTML = '';
    for (const el of $$('[data-act=askNut],[data-act=exportNutPlan]')) el.disabled = true;
    status('填写净重、成本及各档出成与报价后自动计算。');
  }
  async function compute() {
    clearTimeout(timer);
    if (!form.isConnected || !form.checkValidity()) return;
    const seq = ++rev,
      plans = {};
    for (const el of $$('.rvLot', list)) plans[el.dataset.lot] = planFor(el, stock.get(+el.dataset.lot));
    const payload = {
      source: manual ? 'manual' : 'book',
      plans,
      future: digits(form, 'future', true),
      target: digits(form, 'target', true),
      ...(manual
        ? { realized: digits(form, 'realized', true) }
        : { profit: t.profit, commodity: choice }),
    };
    try {
      const r = await api('nuts/scenario', payload);
      if (!form.isConnected || seq !== rev) return;
      if (!r.grades) throw Error('本机服务需要重新启动以启用分级出成。');
      report(r, form, ton);
      error.textContent = '';
      latest = payload;
      response = r;
      remembered = { key, signature, payload, ton };
      for (const el of $$('[data-act=askNut],[data-act=exportNutPlan]')) el.disabled = false;
    } catch (e) {
      if (form.isConnected && seq === rev) {
        invalidate();
        status(e.message, true);
      }
    }
  }
  function update(lot) {
    invalidate();
    if (lot) balance(lot, stock.get(+lot.dataset.lot));
    if (form.checkValidity()) timer = setTimeout(compute, 260);
  }
  form.oninput = (e) => {
    if (e.target.tagName === 'SELECT' || e.target.type === 'checkbox') return;
    const lot = e.target.closest('.rvLot');
    if (e.target.name === 'grade' && lot) refreshTargets(lot);
    update(lot);
  };
  form.onchange = (e) => {
    const el = e.target,
      lot = el.closest('.rvLot');
    if (!lot || !(el.tagName === 'SELECT' || el.type === 'checkbox')) return;
    const x = stock.get(+lot.dataset.lot);
    if (el.name === 'commodity') {
      for (const row of $$('.rvPart', lot))
        if (valOf(row, 'product') === lot.dataset.name) read(row, 'product').value = el.value;
      lot.dataset.name = el.value;
    }
    if (['weightUnit', 'priceUnit', 'costMode', 'mode'].includes(el.name)) changeUnits(lot, el, x);
    toggleLot(lot);
    update(lot);
  };
  form.onclick = async (e) => {
    const b = e.target.closest('[data-rv]');
    if (!b) return;
    let lot = b.closest('.rvLot');
    const action = b.dataset.rv;
    try {
      if (action === 'history')
        return await showHistory(lot, stock.get(+lot.dataset.lot), () => update(lot));
      if (action === 'addLot') {
        if (list.children.length >= 50) throw Error('最多可独立试算 50 批。');
        lot = add(++nextId, { commodity: list.lastElementChild.dataset.name, mode: 'direct' });
        lot.scrollIntoView({ block: 'center' });
      } else if (action === 'removeLot') {
        if (list.children.length === 1) throw Error('请至少保留一批。');
        lot.remove();
        lot = null;
      } else if (action === 'add') {
        const parts = $('.rvParts', lot);
        if (parts.children.length >= 50) throw Error('每批最多 50 档。');
        parts.insertAdjacentHTML(
          'beforeend',
          outputRow(lot.dataset.name, valOf(lot, 'mode'), valOf(lot, 'weightUnit')),
        );
        read(parts.lastElementChild, 'grade').focus();
        refreshTargets(lot);
      } else if (action === 'drop') {
        if ($$('.rvPart', lot).length === 1) throw Error('至少保留一档。');
        b.closest('.rvPart').remove();
        read(lot, 'stress').checked = false;
        toggleLot(lot);
      }
      update(lot);
    } catch (err) {
      toast(err.message, true);
    }
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    await compute();
    if (response) $('#scenarioFacts').scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  actions.askNut = () => {
    if (!latest) throw Error('请先完成有效试算');
    askData = latest;
    location.hash = 'assistant/trial';
  };
  actions.exportNutPlan = async () => {
    if (!latest) throw Error('请先完成有效试算');
    await api('nuts/scenario', { ...latest, download: true }, true);
  };
  actions.resetNut = () => {
    remembered = null;
    route();
  };
  invalidate();
  await compute();
}
