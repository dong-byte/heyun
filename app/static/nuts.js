'use strict';
let N;
const jin = (n) => (n / 1000).toLocaleString('zh-CN', { maximumFractionDigits: 3 });
const hs = (id) => 'HS' + String(id).padStart(6, '0');
const batchName = (x) => `B${x.id} · ${x.commodity} · ${x.grade} · ${jin(x.qty)} 斤`;
const nutLink = (id, label = hs(id)) => button('nutDetail', label, '', 'text', id);
const nutActions = (kind, style = '', id = '') =>
  onlyWrite(
    button(
      'nutNew',
      kind === 'buy' ? '收购入库' : N.kinds[kind],
      {
        buy: 'scale',
        sell: 'truck',
        sort: 'sliders-horizontal',
        fee: 'wallet',
        loss: 'package-open',
        back: 'rotate-ccw',
        reject: 'rotate-ccw',
      }[kind],
      style,
      kind + ':' + id,
    ),
  );
const sumRows = (items, fn) => items.reduce((s, v) => s + fn(v), 0);
const cash = (v) => `<b class="${v < 0 ? 'neg' : 'pos'}">${yuan(v)}</b>`;
const nFind = (id) => N.docs.find((x) => x.id === +id);
const nSt = (id) => N.stock.find((x) => x.id === +id);
const nPeople = (id) => N.people.find((x) => x.id === +id);
const nOpts = (arr, sel) => arr.map((x) => opt(x, x, sel)).join('');
async function loadN() {
  N = await api('nuts');
}
const topNut = () =>
  `<div class="metrics nutTotals">${stat('原料结存 · 斤', jin(sumRows(N.stock, (x) => (x.raw ? x.qty : 0)))) + stat('分级成品 · 斤', jin(sumRows(N.stock, (x) => (!x.raw ? x.qty : 0)))) + stat('库存成本 · 元', yuan(N.totals.cost)) + stat('累计已实现利润 · 元', yuan(N.totals.profit), N.totals.profit < 0 ? 'neg' : 'pos')}</div>`;
const nutAmount = (d) =>
  ['back', 'sell'].includes(d.kind)
    ? d.revenue
    : d.kind === 'fee'
      ? d.expense
      : ['sort', 'opening'].includes(d.kind)
        ? sumRows(d.lines, (x) => Math.max(x.cost, 0))
        : d.kind === 'loss'
          ? d.expense
          : sumRows(d.lines, (x) => x.amount) * (d.kind === 'reject' ? -1 : 1);
const nutQty = (d) => sumRows(d.lines, (x) => (d.kind === 'sort' ? Math.max(0, x.qty) : Math.abs(x.qty)));
const nutHeaders = [
  '单号 / 日期',
  '业务',
  '客户 / 车牌',
  '品种或等级',
  '数量 (斤)',
  '业务金额 (元)',
  '利润影响 (元)',
  '状态',
];
const nutRow = (d) =>
  tr(
    `${nutLink(d.id)}<p>${d.day}</p>`,
    badge(
      d.kind === 'buy' && d.data.count ? '整件进货' : N.kinds[d.kind],
      { opening: 'blue', buy: 'green', sell: 'blue', sort: 'amber', loss: 'red', fee: 'muted' }[d.kind] ||
        'red',
    ),
    `${esc(d.partner || d.data.reference) || '—'}<p>${esc(d.plate)}</p>`,
    esc(
      d.lines
        .filter((x) => d.kind !== 'sort' || x.qty > 0)
        .map((x) => x.commodity + ' · ' + x.grade)
        .join(' / ') ||
        (d.data.commodity || d.slices[0]?.commodity || '') + ' · ' + Object.keys(d.data.fees).join('、'),
    ),
    nutQty(d) ? jin(nutQty(d)) : '—',
    yuan(nutAmount(d)),
    d.reversed ? '—' : cash(d.profit),
    d.reversed ? badge('已冲销', 'muted') : badge('已入账', 'green'),
  );
pages.nuts = async (id) => {
  await loadN();
  content(
    titleBar(
      '粮油收购与出货',
      '支持过磅、按件采购和多品类混卖。库存统一按净重核算，1 公斤 = 2 斤。',
      button('nutExport', '导出台账', 'download') +
        nutActions('fee') +
        nutActions('sell') +
        nutActions('buy', 'primary'),
    ) +
      topNut() +
      grainBar() +
      `<div class="nutFlow">${[
        ['buy', 'scale', '收购入库', '过磅或整件进货'],
        ['sort', 'sliders-horizontal', '分级加工', '合批筛选与计损'],
        ['sell', 'truck', '销售出库', '多批分次出货'],
        ['profit', 'chart-line', '余货保本', '核算剩余货值'],
      ]
        .map(
          ([k, ic, t, s], i) =>
            `<button data-act="nutStep" data-id="${k}"><i>${icon(ic, 23)}</i><div><b>${t}</b><p>${s}</p></div>${i < 3 ? icon('chevron-right') : ''}</button>`,
        )
        .join('')}</div>` +
      panel(
        '粮油业务流水',
        `<div class="filters"><input id="nsearch" placeholder="查单号、称呼、车牌或等级" aria-label="搜索粮油流水"><select id="nkind" aria-label="业务类型">${
          opt('', '全部类型') +
          Object.entries(N.kinds)
            .map(([k, v]) => opt(k, v))
            .join('')
        }</select>${field('开始日期', 'from', '', 'date', `id="nstart" max="${S.today}"`) + field('结束日期', 'to', '', 'date', `id="nend" max="${S.today}"`)}</div><div id="nutTable"></div><div id="nutTotals"></div><p class="hint">上方总览和导出覆盖全部品类。流水按整单展示，混卖单的品类分摊请查看数据看板。点击单号可打印或退货。分级金额含投入成本与本次加工费，收购金额为货款。冲销记录不计入合计。</p>`,
        nutActions('back', 'small') + nutActions('reject', 'small') + nutActions('loss', 'small'),
        'data',
      ),
  );
  function filter() {
    const q = $('#nsearch').value.toLowerCase(),
      kind = $('#nkind').value;
    const docs = N.docs.filter(
      (d) =>
        (!grainChoice || d.slices.some((x) => x.commodity === grainChoice)) &&
        (!kind || kind === d.kind) &&
        d.day >= $('#nstart').value &&
        d.day <= ($('#nend').value || S.today) &&
        [
          hs(d.id),
          d.plate,
          d.partner,
          d.data.reference,
          d.data.origin,
          d.data.lotCode,
          ...d.slices.map((x) => x.commodity),
          d.note,
          ...d.lines.map((x) => x.grade),
        ]
          .join(' ')
          .toLowerCase()
          .includes(q),
    );
    bindPages(docs, nutHeaders, nutRow, $('#nutTable'));
    $('#nutTotals').innerHTML =
      `<div class="totalLine">所选整单合计　净销售 ${yuan(sumRows(docs, (d) => (d.reversed ? 0 : d.revenue)))} 元　 · 　已实现利润 ${yuan(sumRows(docs, (d) => (d.reversed ? 0 : d.profit)))} 元</div>`;
  }
  $$('.filters input,.filters select').forEach((el) => (el.oninput = filter));
  filter();
  wireGrain();
  if (id === 'buy' && canWrite()) {
    history.replaceState(null, '', '#nuts');
    actions.nutNew('buy');
  }
};
actions.nutStep = (k) => {
  if (k === 'profit') location.hash = 'nutProfit';
  else if (canWrite()) actions.nutNew(k);
  else location.hash = 'peanutStock';
};
actions.nutExport = () => api('nuts/export', {}, true);
pages.peanutStock = async () => {
  await loadN();
  content(
    titleBar(
      '分级与库存',
      '顶部为全部品类合计。可按批次投入、分级、压榨、碾米和分次出售。',
      button('processTrial', '加工测算', 'calculator') +
        link('nutProfit', '余货保本', 'chart-line') +
        nutActions('sell') +
        nutActions('sort', 'primary'),
    ) +
      topNut() +
      grainBar() +
      panel(
        '在库批次',
        `<div class="filters"><input id="bsearch" aria-label="搜索批次" placeholder="查批号、品种、用途或客户"><select id="btype" aria-label="类型">${opt('', '全部批次') + opt('1', '原料') + opt('0', '分级成品')}</select></div><div id="nutLots"></div>`,
        (admin() ? button('opening', '登记期初库存', 'clipboard-list', 'small') : '') +
          nutActions('loss', 'small') +
          button('nutExport', '导出台账', 'download', 'small'),
        'data',
      ),
  );
  function filter() {
    const q = $('#bsearch').value.toLowerCase();
    bindPages(
      N.stock.filter(
        (x) =>
          (!grainChoice || x.commodity === grainChoice) &&
          (!$('#btype').value || +$('#btype').value === x.raw) &&
          [
            batchName(x),
            x.destination,
            x.partner,
            x.plate,
            nFind(x.doc)?.data.reference,
            nFind(x.doc)?.data.origin,
            nFind(x.doc)?.data.lotCode,
          ]
            .join(' ')
            .toLowerCase()
            .includes(q),
      ),
      [
        '批次 / 来源单',
        '品种或等级',
        '来源 / 用途',
        '结存 (斤)',
        '成本 (元/斤)',
        '结存金额 (元)',
        '操作',
      ],
      (x) =>
        tr(
          `<b>B${x.id}</b> ${nutLink(x.doc)}<p>${x.day}</p>`,
          `${esc(x.commodity)} · ${esc(x.grade)}<p>${badge(x.raw ? '原料' : '成品', x.raw ? 'amber' : 'green')} ${nFind(x.doc)?.data.expiry ? '到期 ' + esc(nFind(x.doc).data.expiry) : ''}</p>`,
          esc(
            [nFind(x.doc)?.data.reference, x.destination || x.partner].filter(Boolean).join(' · ') || '—',
          ),
          `<b>${jin(x.qty)}</b>`,
          x.unit,
          yuan(x.cost),
          button('nutTrace', '追溯', '', 'text', x.id) +
            (hasChain(x.commodity)
              ? link('chain/' + encodeURIComponent(x.commodity) + '/' + x.id, '定价', '', 'text')
              : '') +
            button('processTrial', '测算', '', 'text', 'lot:' + x.id) +
            onlyWrite(
              button('nutNew', '分级', '', 'text', 'sort:' + x.id) +
                button('nutNew', '出货', '', 'text', 'sell:' + x.id),
            ),
        ),
      $('#nutLots'),
    );
  }
  $('#bsearch').oninput = $('#btype').oninput = filter;
  filter();
  wireGrain();
};
actions.nutTrace = (id) => {
  const docs = N.docs.filter((d) => d.lines.some((x) => x.lot === +id));
  modal(
    '批次追溯 · B' + id,
    table(
      ['凭证', '日期', '业务', '来源或去向', '重量变化 (斤)', '金额变化 (元)'],
      docs.map((d) => {
        const lines = d.lines.filter((x) => x.lot === +id);
        return tr(
          nutLink(d.id),
          d.day,
          esc(N.kinds[d.kind]) + (d.reversed ? ' · 已冲销' : ''),
          esc(
            d.partner ||
              d.lines
                .filter((x) => x.lot !== +id)
                .map((x) => 'B' + x.lot)
                .join(' / '),
          ),
          jin(sumRows(lines, (x) => x.qty)),
          yuan(sumRows(lines, (x) => x.cost)),
        );
      }),
    ) + box('点击凭证可查看同一张单据的全部投入与产出，再点击批号追溯上下游。'),
    true,
  );
};
pages.customers = async () => {
  await loadN();
  content(
    titleBar(
      '客户档案',
      '同名客户可用档案编号、电话与车牌区分。自定义字段可登记村组、结算习惯等。',
      button('nutPerson', '新增客户', 'user-plus', 'primary'),
    ) +
      panel(
        '粮油业务往来客户',
        '<div class="filters"><input id="peopleQ" placeholder="搜索称呼、电话、车牌、加工地点" aria-label="搜索客户"></div><div id="peopleTable"></div>',
        badge(N.people.length + ' 位'),
        'data',
      ),
  );
  function filter() {
    const q = $('#peopleQ').value.toLowerCase();
    bindPages(
      N.people.filter((p) => JSON.stringify(p).toLowerCase().includes(q)),
      ['称呼 / 编号', '身份', '联系电话', '打米或经营地点', '常用车牌', '累计收购 / 销售 (斤)', '操作'],
      (p) => {
        const docs = N.docs.filter((d) => d.person === p.id && !d.reversed);
        const total = (a, b) =>
          jin(sumRows(docs, (d) => (d.kind === a ? nutQty(d) : d.kind === b ? -nutQty(d) : 0)));
        return tr(
          `<b>${esc(p.name)}</b>　#${p.id}`,
          badge(p.role, 'blue'),
          esc(p.phone) || '—',
          esc(p.place) || '—',
          esc(p.plate) || '—',
          total('buy', 'reject') + ' / ' + total('sell', 'back'),
          button('personDocs', '往来', '', 'text', p.id) + button('nutPerson', '编辑', '', 'text', p.id),
        );
      },
      $('#peopleTable'),
    );
  }
  $('#peopleQ').oninput = filter;
  filter();
};
actions.personDocs = (id) => {
  const p = nPeople(id);
  modal(
    p.name + ' · 往来记录',
    Object.entries(p.extra)
      .map(([k, v]) => kv(esc(k), esc(v)))
      .join('') + table(nutHeaders, N.docs.filter((d) => d.person === +id).map(nutRow)),
    true,
  );
};
const listLine = (key, value = '', name = '') =>
  `<div class="nline">${key === 'fees' ? field('费用名称', 'name', name, 'text', 'required list="feeNames"') + num('金额', 'value', value, '元', '.01', 0) : field('字段名', 'attrName', name, 'text', 'required maxlength="24" list="attrNames"') + field('内容', 'value', value, 'text', 'required maxlength="120"')}${button('dropNutLine', '移除', 'x', 'text')}</div>`;
const attrList = () =>
  `<datalist id="attrNames">${[...new Set([...N.people.flatMap((p) => Object.keys(p.extra)), ...N.docs.flatMap((d) => Object.keys(d.data.extra)), '水分', '出米率', '村组', '结算方式', '筛号'])].map((x) => opt(x, x)).join('')}</datalist>`;
const nBlock = (title, key, items = '', action = '添加一行') =>
  `<div class="nBlock"><div class="cardhead"><h3>${esc(title)}</h3>${button('addNutLine', action, 'plus', 'small', key)}</div><div id="nl-${key}">${items}</div></div>`;
const readLines = (key) =>
  $$('#nl-' + key + ' .nline', dialog).map((el) =>
    Object.fromEntries(
      $$('input,select', el)
        .filter((x) => !x.disabled)
        .map((x) => [
          x.name === 'outCommodity'
            ? 'commodity'
            : x.name === 'attrName'
              ? 'name'
              : x.name === 'otherVariety'
                ? 'variety'
                : x.name === 'otherGrade'
                  ? 'grade'
                  : x.name,
          x.value,
        ]),
    ),
  );
const personFields = (p = {}, pre = '') =>
  `<div class="grid2">${field('称呼', pre + 'name', p.name, 'text', 'required maxlength="40"') + select('客户类型', pre + 'role', nOpts(N.roles, p.role)) + field('联系电话', pre + 'phone', p.phone, 'tel', 'maxlength="32"') + field('常用车牌', pre + 'plate', p.plate) + field('加工地点 / 经营地址', pre + 'place', p.place)}</div>`;
actions.nutPerson = (id) => {
  const p = nPeople(id) || { extra: {} };
  formModal(
    id ? '编辑客户档案' : '新增客户档案',
    personFields(p) +
      attrList() +
      nBlock(
        '自定义档案字段',
        'extra',
        Object.entries(p.extra)
          .map(([k, v]) => listLine('extra', v, k))
          .join(''),
        '添加字段',
      ),
    async (d) => {
      await api('nuts/people', { ...d, id, extra: readLines('extra') });
      await done('客户档案已保存');
    },
  );
};
let nKind = '',
  nutReturns = [];
const nQty = (title, k = 'qty', v = '', min = '.001') => num(title, k, v, '斤', '.001', min);
const nPrice = (title, k = 'price', v = '') => num(title, k, v, '元/斤', '.0001', '.0001');
const lotLine = (id = '') =>
  `<div class="nline">${select('选择库存批次', 'lot', N.stock.map((x) => opt(x.id, batchName(x), id || N.stock.find((v) => v.commodity === grainChoice)?.id)).join(''), 'required') + (nKind === 'sell' ? select('销售方式', 'sellMode', opt('weight', '称重') + opt('packed', '整件')) : '') + nQty(nKind === 'sort' ? '投入量' : nKind === 'sell' ? '销售净重' : '报损量') + (nKind === 'sell' ? nPrice('销售单价') + packFields() : '') + button('dropNutLine', '移除', 'x', 'text')}</div>`;
const outputLine = (grade = '', dest = '') =>
  `<div class="nline">${select('产出品类', 'outCommodity', outputOpts('', '沿用原料')) + field('等级 / 筛号', 'grade', grade, 'text', 'required list="gradeNames"') + field('用途', 'destination', dest, 'text', 'list="destNames"') + nQty('产出量') + nPrice('参考售价') + button('dropNutLine', '移除', 'x', 'text')}</div>`;
actions.addNutLine = (key) => {
  const el = $('#nl-' + key);
  el.insertAdjacentHTML(
    'beforeend',
    key === 'splits'
      ? `<div class="nline">${select('品类', 'outCommodity', grainOpts('', '同主品类')) + field('品种', 'otherVariety', '', 'text', 'maxlength=32') + field('另计价等级', 'otherGrade', '', 'text', 'required list="gradeNames"') + nQty('净重', 'weight') + nPrice('单价', 'unitPrice') + button('dropNutLine', '移除', 'x', 'text')}</div>`
      : key === 'inputs'
        ? lotLine()
        : key === 'outputs'
          ? outputLine()
          : listLine(key),
  );
  updateNut();
  $('input', el.lastElementChild)?.focus();
};
actions.dropNutLine = (i, b) => {
  b.closest('.nline').remove();
  updateNut();
};
function updateNut() {
  const f = $('#editForm');
  if (!f || !$('#nutPreview')) return;
  modeFields();
  const d = formData(f),
    fields = f.elements,
    kind = nKind;
  const fees = sumRows(readLines('fees'), (r) => +r.value || 0);
  let summary = '';
  if (['buy', 'sell'].includes(kind)) {
    const isNew = d.person === 'new';
    $('#quickPerson').hidden = !isNew;
    $$('input,select', $('#quickPerson')).forEach((e) => (e.disabled = !isNew));
  }
  if (kind === 'buy' && d.buyMode === 'packed') {
    const due = d.count * d.eachPrice;
    summary = `实收净重 <b>${fmt(d.count * d.netEach, 3)} 斤</b>　应付货款 <b>¥ ${fmt(due)}</b>　入库成本 <b>¥ ${fmt(due + fees)}</b>`;
  } else if (kind === 'buy') {
    const weight = (d.gross - d.tare) * (d.weightUnit === '公斤' ? 2 : 1),
      bags = d.bags * d.per,
      net = weight - bags;
    const splits = readLines('splits');
    const main = net - sumRows(splits, (x) => +x.weight);
    const value = (q, p) => Math.round((q * p + 1e-9) * 100) / 100;
    const due = value(main, d.price) + sumRows(splits, (x) => value(+x.weight, +x.unitPrice));
    summary = `${splits.length ? '主品种 ' + fmt(main, 3) + ' 斤　' : ''}包装扣重 <b>${fmt(bags, 3)} 斤</b>　结算净重 <b>${fmt(net, 3)} 斤</b>　应付货款 <b>¥ ${fmt(due)}</b>　入库成本 <b>¥ ${fmt(due + fees)}</b>`;
  } else if (kind === 'sort') {
    const value = d.method === 'value';
    $$('#nl-outputs [name=price]').forEach((x) => {
      x.disabled = !value;
      x.closest('label').hidden = !value;
    });
    const a = sumRows(readLines('inputs'), (x) => +x.qty),
      b = sumRows(readLines('outputs'), (x) => +x.qty);
    summary = `投入 <b>${fmt(a, 3)} 斤</b>　产出 <b>${fmt(b, 3)} 斤</b>　差额 <b>${fmt(a - b, 3)} 斤</b>　${Math.abs(a - b - d.waste) < 0.0001 ? '重量相符' : '请核对筛选损耗'}　产出率 ${a ? fmt((100 * b) / a) + '%' : '—'}　加工费 ¥ ${fmt(fees)}`;
  } else if (kind === 'sell') {
    const items = readLines('inputs'),
      a = sumRows(items, (x) =>
        x.sellMode === 'packed'
          ? x.count * x.eachPrice
          : Math.round((x.qty * x.price + 1e-9) * 100) / 100,
      );
    summary = `共 <b>${fmt(
      sumRows(items, (x) => (x.sellMode === 'packed' ? x.count * x.netEach : +x.qty)),
      3,
    )} 斤</b>　货款 <b>¥ ${fmt(a)}</b>　扣销售费后 <b>¥ ${fmt(a - fees)}</b>`;
  } else if (kind === 'back' || kind === 'reject') {
    const x = nutReturns.find((x) => x.id === +fields.ref.value);
    summary = `可退 <b>${jin(x.max)} 斤</b>　原价 ${esc(x.price)} 元/斤　预计退款 <b>¥ ${fmt(x.price * d.qty)}</b>`;
  }
  $('#nutPreview').innerHTML = summary || `单据费用合计　<b>¥ ${fmt(fees)}</b>`;
}
actions.opening = () => {
  const token = nonce(),
    start = N.docs.find((d) => d.kind === 'opening' && !d.reversed)?.day;
  formModal(
    '登记粮油期初库存',
    box(
      '仅登记启用系统前已经在库的货物，每个原批号单独录入一次。请填写剩余库存的总成本，勿重复补录相同的收购单。',
    ) +
      grainFields() +
      `<div class="grid2">${dateInput('统一盘点日', 'day', start || S.today) + field('原批号或盘点单行号', 'reference', '', 'text', 'required maxlength="60"') + select('库存类型', 'stage', opt('raw', '原料') + opt('finished', '分级成品')) + field('等级 / 规格', 'grade', '', 'text', 'required maxlength="48"') + nQty('实际结存重量') + num('剩余货物总成本', 'totalCost', '', '元', '.01', '.01') + field('预定用途', 'destination') + field('备注', 'note')}</div><div id="openingCheck" class="totalLine"></div>`,
    async (d) => {
      const r = await api('nuts/post', { ...d, quality: qualityData(d), kind: 'opening', token });
      await done('已登记期初库存');
      actions.nutDetail(r.id);
    },
    '确认入库',
  );
  const f = $('#editForm');
  wireQuality(f);
  if (start) f.elements.day.readOnly = true;
  f.oninput = () => {
    const d = formData(f);
    $('#openingCheck').textContent =
      d.totalCost > 0 && d.qty > 0
        ? '折合单位成本 ' + fmt(d.totalCost / d.qty, 4) + ' 元/斤'
        : '期初结存只增加库存，出货后才结转成本。';
  };
  f.oninput();
};
actions.nutNew = (value) => {
  const [kind, id] = value.split(':');
  nKind = kind;
  if (['sell', 'sort', 'loss'].includes(kind) && !N.stock.length)
    throw Error('库存为空，请先登记期初或收购入库');
  const buy = kind === 'buy',
    sell = kind === 'sell',
    sort = kind === 'sort',
    trade = buy || sell,
    ret = kind === 'back' || kind === 'reject';
  const nonceId = nonce();
  let html = `<div class="grid3">${dateInput('业务日期', 'day', S.today)}`;
  if (trade) {
    const sorted = [...N.people].sort(
      (a, b) => ((b.role === '卖粮户') - (a.role === '卖粮户')) * (buy ? 1 : -1),
    );
    html +=
      select(
        buy ? '卖家档案' : '购货客户',
        'person',
        sorted.map((p) => opt(p.id, `${p.name} #${p.id} ${p.phone}`)).join('') +
          opt('new', '＋ 新建客户'),
        'required',
      ) +
      field('本次车牌', 'plate', sorted[0]?.plate || '', 'text', 'placeholder="请输入实际车牌"') +
      '</div>';
    html += `<div id="quickPerson" hidden>${personFields({ role: buy ? '卖粮户' : '食品厂' }, 'new_')}</div>`;
    if (buy)
      html +=
        grainFields() +
        `<div class="grid3">${field('产地 / 加工地点', 'place', sorted[0]?.place) + field('等级 / 规格', 'grade', '', 'text', 'required list="gradeNames" placeholder="可选或自行输入"') + field('预定用途', 'destination', '', 'text', 'list="destNames"')}</div><div class="grid2">${select('进货方式', 'buyMode', opt('weight', '车辆过磅 / 散装称重') + opt('packed', '整件进货'))}</div><div id="wbBuy"><div class="grid3">${select('称重单位', 'weightUnit', nOpts(['斤', '公斤'])) + num('重车 / 毛重', 'gross', '', '', '.001', '.001') + num('空车重 / 车皮', 'tare', '', '', '.001') + nPrice('收购单价') + num('包数', 'bags', 0, '包', '1') + nQty('每包扣重', 'per', 0, 0)}</div>${nBlock('同车另计价 · 质检按主品类记录', 'splits', '', '增加品种')}</div><div id="packBuy" hidden><div class="grid3">${packFields()}</div><p class="hint">每件按实际净重填斤，按件计价。油品请核实净质量，不能把升数直接当斤数。</p></div>`;
  } else {
    if (sort)
      html +=
        select('加工成本分摊方式', 'method', opt('weight', '按产出重量') + opt('value', '按参考货值')) +
        nQty('筛选损耗', 'waste', 0, 0);
    html += '</div>';
  }
  if (sort)
    html += select(
      '加工工序',
      'process',
      nOpts(['筛选分级', '烘干', '色选', '脱壳', '压榨', '碾米', '制粉', '分装', '混配', '其他']),
    );
  if (kind === 'fee')
    html +=
      select(
        '费用归属',
        'commodity',
        opt('全店公共费用', '全店公共费用', grainChoice || '全店公共费用') + grainOpts(grainChoice),
      ) + box('可归到单一品类或记作公共开支。公共开支只从粮油整体利润扣除。');
  if (ret) {
    nutReturns = N.docs
      .filter(
        (d) => !d.reversed && d.kind === (kind === 'back' ? 'sell' : 'buy') && (!id || d.id === +id),
      )
      .flatMap((d) =>
        d.lines.map((x) => ({
          ...x,
          max: Math.min(x.left, kind === 'back' ? Infinity : nSt(x.lot)?.qty || 0),
          label: `${hs(d.id)} · ${d.partner} · B${x.lot} ${x.commodity} ${x.grade} · ${x.price} 元/斤`,
        })),
      )
      .filter((x) => x.max > 0);
    if (!nutReturns.length) throw Error('没有可退的原单明细，请核对余量');
    html +=
      select(
        '原单明细',
        'ref',
        nutReturns.map((x) => opt(x.id, x.label + ' · 可退 ' + jin(x.max) + ' 斤')).join(''),
      ) +
      nQty('本次退货数量') +
      box(
        kind === 'back'
          ? '按原单货款和结转成本恢复原批库存。损坏部分请另记报损。'
          : '仅退回尚未用完的原批原料。原采购货款按比例退回，未退的进货费用计入当期。',
      );
  }
  if (sell || sort || kind === 'loss')
    html += nBlock(sort ? '投入批次' : sell ? '出货明细' : '报损明细', 'inputs', lotLine(id), '增加批次');
  if (sort)
    html +=
      nBlock('分级产出', 'outputs', outputLine(), '增加等级') +
      box(
        '混合投入不同品类时请明确每项产出品类。副产品单列，实际损耗的成本由产出分担。选按参考货值时，每级的分摊权重为产出斤数乘以参考售价。',
      );
  const feeNames = [
    '包装费',
    '电费',
    '工人工资',
    '工具损耗',
    '进货运费',
    '发货运费',
    '退货运费',
    '装卸费',
    '分拣工资',
    '其他',
  ];
  html += `<datalist id="gradeNames">${[...new Set(N.stock.map((s) => s.grade))].map((x) => opt(x, x)).join('')}</datalist><datalist id="destNames">${nOpts(['食品厂', '油厂', '待筛选', '贸易商'])}</datalist><datalist id="feeNames">${nOpts(feeNames)}</datalist>${attrList()}`;
  html +=
    nBlock(
      buy ? '到仓费用 · 计入库存' : sort ? '加工费用 · 计入成品成本' : '当期费用 · 直接扣减利润',
      'fees',
      kind === 'fee' ? listLine('fees') : '',
      '添加费用',
    ) +
    nBlock('附加信息', 'extra', '', '添加字段') +
    field(
      ret || kind === 'loss' ? '原因' : '备注（选填）',
      'note',
      '',
      'text',
      ret || kind === 'loss' ? 'required' : '',
    ) +
    '<div id="nutPreview" class="totalLine"></div>';
  const form = formModal(
    kind === 'buy' ? '收购入库' : N.kinds[kind],
    html,
    async (d) => {
      const data = { kind, day: d.day, note: d.note, token: nonceId };
      if (buy) Object.assign(data, { packed: d.buyMode === 'packed', quality: qualityData(d) });
      for (const k of [
        'person',
        'place',
        'grade',
        'variety',
        'fieldId',
        'destination',
        'weightUnit',
        'commodity',
        'process',
        'origin',
        'lotCode',
        'expiry',
        'count',
        'netEach',
        'eachPrice',
        'gross',
        'tare',
        'bags',
        'per',
        'plate',
        'method',
        'waste',
        'qty',
        'ref',
        'price',
      ])
        if (k in d) data[k] = d[k];
      if (trade && d.person === 'new') {
        data.newPerson = Object.fromEntries(
          Object.entries(d)
            .filter(([k]) => k.startsWith('new_'))
            .map(([k, v]) => [k.slice(4), v]),
        );
        data.plate ||= data.newPerson.plate;
        data.place ||= data.newPerson.place;
      }
      for (const k of ['inputs', 'outputs', 'fees', 'extra', 'splits']) data[k] = readLines(k);
      if (data.packed) data.splits = [];
      const result = await api('nuts/post', data);
      await done(hs(result.id) + ' 已入账');
      actions.nutDetail(result.id);
    },
    '确认入账',
    true,
  );
  if (buy) wireQuality(form);
  if (trade)
    form.elements.person.onchange = (e) => {
      const p = nPeople(e.target.value);
      form.elements.plate.value = p?.plate || '';
      if (buy) form.elements.place.value = p?.place || '';
      updateNut();
    };
  form.oninput = updateNut;
  form.onchange = updateNut;
  updateNut();
};
actions.nutDetail = (id) => {
  const d = nFind(id),
    z = d.data;
  const fees = Object.entries(z.fees)
    .map(([k, v]) => `${esc(k)} ${yuan(v)} 元`)
    .join('　');
  modal(
    (d.kind === 'buy' && d.data.count ? '整件进货' : N.kinds[d.kind]) + ' · ' + hs(id),
    `<div class="ticket"><div class="row">${badge('手工录入', 'blue')}${badge(d.reversed ? '已冲销' : '有效', d.reversed ? 'red' : 'green')} ${d.day}　${esc(d.operator)}</div>
 ${d.partner ? kv('往来客户 / 车牌', esc(d.partner) + '　' + esc(d.plate)) : ''}${z.place ? kv('地点', esc(z.place)) : ''}
 ${grainDetails(z)}${z.gross ? kv('重车 − 车皮 − 包装 = 净重（斤）', `${jin(z.gross)} − ${jin(z.tare)} − ${z.bags} × ${jin(z.per)} = ${jin(z.net)}`) + kv('收购货款', `¥ ${yuan(sumRows(d.lines, (x) => x.amount))}`) : ''}
 ${z.reference ? kv('原批号 / 盘点单行号', esc(z.reference)) + kv('期初类型', z.stage === 'raw' ? '原料' : '分级成品') : ''}
 ${z.method ? kv('分摊方式 / 筛选损耗', `${z.method === 'weight' ? '按重量' : '按参考货值'}　${jin(z.waste)} 斤`) : ''}
 ${z.original ? kv('退货原单', nutLink(z.original)) : ''}
 ${
   d.lines.length
     ? table(
         ['批号', '等级 / 用途', '库存变化 (斤)', '单价或参考价', '货款 (元)', '库存成本变化 (元)'],
         d.lines.map((x) =>
           tr(
             `<button class="link" data-act="nutTrace" data-id="${x.lot}">B${x.lot}</button>`,
             esc(x.commodity) +
               ' · ' +
               esc(x.grade) +
               ' ' +
               esc(x.destination) +
               (z.inputQty && x.qty > 0 ? '<p>占投入 ' + fmt((x.qty / z.inputQty) * 100) + '%</p>' : ''),
             jin(x.qty),
             esc(x.price) || '—',
             x.amount ? yuan(x.amount) : '—',
             yuan(x.cost),
           ),
         ),
       )
     : ''
 }
 ${fees ? kv('费用明细', fees) : ''}${kv('销售净额 / 已售成本 / 当期费用', `${yuan(d.revenue)} / ${yuan(d.cogs)} / ${yuan(d.expense)} 元`)}${kv('原单利润影响', cash(d.profit) + ' 元')}${Object.entries(
   z.extra,
 )
   .map(([k, v]) => kv(esc(k), esc(v)))
   .join(
     '',
   )}${d.note ? kv('备注', esc(d.note)) : ''}${d.reversed ? kv('冲销', d.reversed + ' ' + esc(d.reason)) : ''}</div>
 <footer>${!d.reversed && admin() ? button('undoNut', '冲销', 'rotate-ccw', 'danger', id) : ''}${!d.reversed && ['buy', 'sell'].includes(d.kind) ? nutActions(d.kind === 'buy' ? 'reject' : 'back', '', id) : ''}${button('nutPrint', '打印凭证', 'printer', 'primary')}</footer>`,
    true,
  );
};
actions.nutPrint = () => {
  document.body.classList.add('printTicket');
  try {
    window.print();
  } finally {
    document.body.classList.remove('printTicket');
  }
};
actions.undoNut = (id) =>
  formModal(
    '冲销 ' + hs(id),
    field('冲销原因', 'reason', '', 'text', 'required') +
      box('冲销后保留原记录，涉及同一批次的后续单据请先倒序冲销。'),
    async (d) => {
      await api('nuts/undo', { id, ...d });
      await done('已冲销');
    },
    '确认冲销',
  );
pages.nutProfit = async (id, name) => {
  if (!document.querySelector('link[data-residual]')) {
    const sheet = document.createElement('link');
    sheet.rel = 'stylesheet';
    sheet.href = '/static/residual.css';
    sheet.dataset.residual = '';
    document.head.append(sheet);
  }
  const module = await import('./residual.js');
  await module.show(id, name);
};
