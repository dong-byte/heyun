'use strict';
let result,
  inputData,
  experimentKey = 'price',
  calcTimer,
  calcVersion = 0;
const paramsNames = {
  qty: '计划投入量 (kg)',
  cost: '投入成本 (元/kg)',
  loss: '预计损耗率 (%)',
  unit: '销售变费 (元/kg)',
  rate: '收入费率 (%)',
  fixed: '分摊固定费 (元)',
  margin: '目标利润率 (%)',
  price: '试销售价 (元/kg)',
  pack: '包装占毛重 (%)',
};
const factorLabels = {
  price: '售价',
  loss: '损耗率',
  cost: '单位成本',
  rate: '收入费率',
  fixed: '固定费',
  qty: '投入量',
  margin: '目标利润率',
};
const qByProduct = (pid) => S.quotes.filter((q) => q.product === Number(pid));
const qLabel = (q) => `${q.day} · ${q.source} · ${q.basis}`;
const freshness = (q) => (q.day < S.today ? '历史参考' : '当日报价');
const planActions = () =>
  link('cases', '方案对比', 'flask-conical') +
  button('exportAnalysis', '导出分析', 'download') +
  onlyWrite(button('savePlan', '保存方案', 'bookmark', 'primary'));
function pricing(id, base) {
  const p = product(id) || S.products.find((p) => p.active);
  if (!p?.active) {
    content(
      titleBar(
        '保本定价分析',
        '通用商品按公斤试算，粮油按批次和市斤核算。',
        link('chain', '产业链定价', 'wheat', 'soft') +
          link('nutProfit', '出成与余货保本', 'scale') +
          onlyWrite(link('master', '添加商品', 'plus', 'primary')),
      ) +
        '<div id="homeDesk"></div>' +
        box('本页可直接按斤试算。通用商品按公斤定价，需先在基础资料添加或启用商品。'),
    );
    pricingDesk.mountHome();
    return;
  }
  const qlist = qByProduct(p.id),
    a = base?.params || { ...p.defaults, qty: p.qty ? p.qty / 1000 : '' },
    qid = base?.quote?.id || '',
    mode = base?.mode || (p.qty ? 'stock' : 'custom');
  content(
    titleBar(
      '保本定价分析',
      '单品试算 · 参数变化自动重算，不会改动实际库存。',
      link('nutProfit', '出成与余货保本', 'scale') + link('chain', '产业链定价', 'wheat') + planActions(),
    ) +
      `<div class="pricingLayout"><section class="card inputs"><div class="cardhead"><h2>${icon('sliders-horizontal')} 方案参数</h2>${button('resetPricing', '重置输入', 'rotate-ccw', 'text', p.id)}</div>
 <form id="calc">${select('选择商品', 'product', productOpts(p.id))}
 <div class="costbar"><span>现存 ${kg(p.qty)} kg</span><b>移动均价 ${p.cost ? fmt(p.cost, 4) : '—'} 元/kg</b></div>
 ${select('成本来源', 'mode', (p.qty ? opt('stock', '读取当前库存均价', mode) : '') + opt('custom', '手工输入成本', mode))}
 <div class="grid2">${Object.entries(paramsNames)
   .slice(0, 8)
   .map(([k, l]) =>
     num(
       l,
       k,
       a[k],
       '',
       { qty: '.001', cost: '.000001', unit: '.0001' }[k] || '.01',
       k === 'qty' ? '.001' : k === 'price' ? '.01' : 0,
       ['loss', 'rate', 'margin'].includes(k) ? 'max="99.99"' : '',
     ),
   )
   .join('')}</div>
 ${field('固定费用分摊依据', 'allocation', base?.allocation ?? '', 'text', 'maxlength="120"')}
 ${select('同规格批发行情', 'quote', qlist.map((q) => opt(q.id, qLabel(q), qid)).join('') + opt('', '不引入市场报价', qid))}
 <div id="pack">${num('包装占毛重比例', 'pack', a.pack, '%', '.01', 0, 'max="99.99"')}</div>
 <p class="hint">${esc(p.defaults.why)}</p><button class="btn primary full" type="submit">${icon('calculator')}重新计算</button></form>
</section>
 <div class="hpColumn">${pricingDesk.fold()}<div class="results" id="results">${empty('正在计算…')}</div></div></div>`,
  );
  const f = $('#calc');
  f.advisor = pricingDesk.mountChat();
  function switchCost() {
    const stock = f.elements.mode.value === 'stock';
    f.elements.cost.readOnly = stock;
    if (stock) f.elements.cost.value = p.cost;
    else f.elements.cost.value = a.cost;
  }
  function switchPack() {
    const q = qlist.find((q) => q.id === +f.elements.quote.value);
    $('#pack').hidden = q?.basis !== '毛重';
    f.elements.pack.disabled = $('#pack').hidden;
  }
  switchCost();
  switchPack();
  f.onsubmit = (e) => {
    e.preventDefault();
    recompute();
  };
  f.oninput = (e) => {
    if (e.target.name === 'product') {
      pricing(e.target.value);
      return;
    }
    if (e.target.name === 'mode') switchCost();
    if (e.target.name === 'quote') switchPack();
    result = null;
    f.advisor.reset();
    calcVersion++;
    clearTimeout(calcTimer);
    $('#results').classList.add('stale');
    calcTimer = setTimeout(recompute, 280);
  };
  recompute();
}
async function recompute() {
  clearTimeout(calcTimer);
  const form = $('#calc');
  if (!form) return;
  const v = ++calcVersion,
    d = formData(form),
    p = product(d.product);
  d.balance = [p.qty, p.amount];
  const el = $('#results');
  result = null;
  form.advisor.reset();
  try {
    if (!form.checkValidity()) {
      el.innerHTML = panel('试算结果', empty('请填写投入量、单位成本和试售价，核对各项费用后再试算。'));
      return;
    }
    const r = await api('analyze', d);
    if (v !== calcVersion || !el.isConnected) return;
    inputData = d;
    result = r;
    el.innerHTML = resultHTML(r);
    form.advisor.set(r, 'product');
    drawAnalysis();
  } catch (e) {
    if (v === calcVersion) el.innerHTML = box(esc(e.message), 'warn');
  } finally {
    el.classList.remove('stale');
  }
}
function resultHTML(r, snapshot = false) {
  const a = r.params,
    s = r.summary,
    m = r.market,
    q = r.quote;
  const metric = (l, x, note, c = '') =>
    `<div class="resmetric ${c}"><span>${l}</span><strong>${x}</strong><small>${note}</small></div>`;
  const info = panel(
    '盈亏平衡与回收量',
    `<div class="grid2 calcData"><div><h3>按销量配货</h3>${kv('单位边际贡献', val(s.cm, ' 元')) + kv('保本销量', val(s.bq, ' kg')) + kv('保本销售额', val(s.sales, ' 元')) + kv('安全边际率', val(s.safety, ' %'))}<p class="hint">投入量随销量同比变化，固定费不变。</p></div><div><h3>整批已购入</h3>${kv('需回收销量', val(s.recovery, ' kg')) + kv('整批采购成本', val(s.goods, ' 元')) + kv('预计销售变费', val(s.variable, ' 元')) + kv('收入计提费用', val(s.commission, ' 元'))}<p class="hint">整批成本已发生，未售部分不计残值。</p></div></div><details class="formula"><summary>查看模型公式与边界</summary><p>投入量 Q，单位投入成本 c，损耗率 l，可售量 S = Q × (1 − l)。单位销售变费 v，固定分摊 F，收入费率 r，目标销售利润率 m，试售价 P。</p><p>整批销售利润 = PS(1 − r) − Qc − Sv − F。保本价 = (Qc + Sv + F) ÷ [S(1 − r)]，目标价将分母换为 S(1 − r − m)。按分向上取整。</p><p>单位边际贡献 M = P(1 − r) − v − c/(1 − l)。按销量配货的保本销量 B = F/M，保本销售额 = BP，安全边际率 = (S − B)/S。整批回收量 = (Qc + F) ÷ [P(1 − r) − v]。分母非正时相应指标显示「—」。销量按 kg 显示三位小数。</p><p>假设相关范围内售价、单位变费及损耗率稳定。未考虑需求、折价、库存期限和税收变化。以上均为条件试算。</p></details>`,
  );
  const market = m
    ? panel(
        '市场可行性',
        `<div class="quoteInfo"><div><b>${esc(r.label)}</b><p>${esc(q.source)} · ${q.day} · ${freshness(q)} · ${q.source_id === 'external' ? '自定义接口' : q.source_id ? '官网采集' : '手工录入'}</p></div><a class="link" href="${esc(q.url)}" target="_blank" rel="noopener">来源 ${icon('external-link', 14)}</a></div>
 ${kv('原始低 / 均 / 高（元/' + q.basis + '公斤）', `${yuan(q.low)} / ${yuan(q.avg)} / ${yuan(q.high)}`)}
 ${kv('净重低 / 均 / 高（元/kg）', `${m.low} / ${m.avg} / ${m.high}`)}
 ${kv('可保本价格区间', m.interval ? m.interval + ' 元/kg' : '无可行区间')}
 ${kv('按市场均价销售的利润', `<span class="${+m.profit < 0 ? 'neg' : 'pos'}">¥ ${m.profit}</span>`)}
 ${kv('均价下的保本采购成本上限', m.cap + ' 元/kg')}
 <p class="hint">${q.basis === '毛重' ? `毛价 ÷ (1 − ${a.pack}%) 折算为每净公斤价格。包装占比为试算假设。` : '已按净重报价，无需再扣包装。'}成本上限含采购附加费，向下取整到分。</p>`,
        badge(m.status, m.reaches ? 'green' : m.feasible ? 'amber' : 'red'),
      )
    : box('本次不引入市场报价。');
  return `<section class="card summary"><div class="cardhead"><h2>${esc(r.label)}</h2>${badge(r.mode === 'stock' ? '库存成本' : '自定义成本', 'blue')}</div><div class="resultGrid">${metric('保本价 · 元/kg', s.base_cent, '理论值 ' + s.base, 'featured') + metric('目标售价 · 元/kg', s.target_cent, '目标利润率 ' + a.margin + '%') + metric('预计可售量 · kg', s.s, '预计损耗 ' + a.loss + '%') + metric('试售利润 · 元', fmt(s.profit), '销售利润率 ' + s.margin + '%', +s.profit < 0 ? 'loss' : 'gain')}</div></section>
 <div class="diagnose ${(m && !m.reaches) || +s.profit < 0 ? 'warn' : ''}"><div class="row"><h3>${icon('lightbulb')} 定价诊断</h3>${!snapshot && S.model ? button('ai', '本地模型解读', 'sparkles', 'small') : snapshot ? badge('公式推导', 'muted') : button('askTrial', '带入经营助手', 'sparkles', 'small')}</div>${r.notes.map((n) => `<p>${esc(n)}</p>`).join('')}<div id="aiOutput"></div></div>${market}${info}
 ${panel('单因素敏感性分析', `<div class="factorTabs" id="factors"></div><div class="chartlegend" id="factorLegend"></div><div id="experiment" class="chart"></div><div id="experimentTable"></div><p class="hint">每次仅改变一项，绿色行为当前基准。百分比参数按百分点调整，其他参数通常按基准的 80% 至 120% 变化。导出可查看全部 35 组。</p>`, badge('7 个因素 × 5 档', 'blue'))}`;
}
function drawAnalysis() {
  if (!result || !$('#experiment')) return;
  const vs = result.experiments.filter((e) => e.factor === experimentKey);
  $('#factors').innerHTML = tabs('factor', factorLabels, experimentKey);
  const lines =
    experimentKey === 'price'
      ? [{ title: '预计利润 (元)', color: palette[0], values: vs.map((v) => v.profit) }]
      : [
          { title: '保本价 (元/kg)', color: palette[0], values: vs.map((v) => v.base) },
          { title: '目标价 (元/kg)', color: '#e6a047', values: vs.map((v) => v.target) },
        ];
  $('#factorLegend').innerHTML = lines.map((s) => dot(s.color, s.title)).join('');
  const values = vs.map(
    (v) => +Number(v.value).toFixed(6) + (['margin', 'rate', 'loss'].includes(experimentKey) ? '%' : ''),
  );
  lineChart($('#experiment'), values, lines, experimentKey === 'price' ? '元' : '元/kg', false);
  $('#experimentTable').innerHTML = table(
    [factorLabels[experimentKey], '保本价', '目标价', '利润 (元)', '保本量 kg'],
    vs.map(
      (v, i) =>
        `<tr class="${v.baseline ? 'baseline' : ''}"><td>${values[i]}</td><td>${v.base}</td><td>${v.target}</td><td>${v.profit}</td><td>${val(v.bq)}</td></tr>`,
    ),
  );
}
function ready() {
  if (!result) throw Error('请等待有效的试算结果');
}
Object.assign(actions, {
  factor(id) {
    experimentKey = id;
    drawAnalysis();
  },
  resetPricing: (id) => pricing(id),
  savePlan() {
    ready();
    const d = { ...inputData, token: nonce() };
    formModal(
      '保存分析快照',
      field(
        '方案名称',
        'title',
        `${product(d.product).name} · ${S.today} 试算`,
        'text',
        'required maxlength="60"',
      ) + box('保存当前成本、参数、行情和敏感性分析结果。后续库存变动不会改变这个快照。'),
      async (x) => {
        await api('plans', { ...d, ...x });
        closeModal();
        location.hash = 'plans';
        toast('已保存方案');
      },
    );
  },
  exportAnalysis() {
    ready();
    return api('export/analysis', inputData, true);
  },
  async ai(id, b) {
    ready();
    makeBusy(b, true);
    const out = $('#aiOutput');
    out.textContent = '正在请求本机模型…';
    try {
      out.textContent = '模型解读（请核对）　' + (await api('explain', inputData)).answer;
    } catch (e) {
      out.textContent = e.message;
    } finally {
      makeBusy(b, false);
    }
  },
});
actions.quoteTrial = (id) => {
  const q = S.quotes.find((x) => x.id === +id);
  location.hash = 'pricing/' + q.product + '/' + q.id;
};
actions.addQuote = () => {
  if (!S.products.some((p) => p.active)) throw Error('请先到基础资料添加对应的商品');
  const f = formModal(
    '录入同规格批发报价',
    select('匹配商品', 'product', productOpts()) +
      `<div class="grid2">${dateInput('采价日期', 'day', S.today) + select('计价口径（元/kg）', 'basis', opt('毛重', '毛重') + opt('净重', '净重')) + field('原始品名', 'name', '', 'text', 'required') + field('原始产地', 'origin', '', 'text', 'required') + field('原始规格', 'spec', '', 'text', 'required') + field('批发市场来源', 'source', '', 'text', 'required')}</div><div class="grid3">${num('低价', 'low', '', '', '.01', '.01') + num('均价', 'avg', '', '', '.01', '.01') + num('高价', 'high', '', '', '.01', '.01')}</div>${field('来源链接（HTTPS）', 'url', '', 'url', 'required')}<p class="hint">仅录入按公斤公布的批发价。请勿使用零售、箱价或袋价。</p>`,
    async (d) => {
      await api('quotes', { ...d, unit: '公斤' });
      focusQuotes([d]);
      await done();
    },
  );
  function fill() {
    const p = product(f.elements.product.value);
    if (p) for (const k of ['name', 'origin', 'spec']) f.elements[k].value = p[k];
  }
  fill();
  f.elements.product.onchange = fill;
};
async function plans(id) {
  if (id) {
    const r = await api('plans/' + Number(id));
    result = r;
    inputData = { id };
    content(
      titleBar(
        esc(r.title),
        `${r.ts}　只读快照 · ${r.model}`,
        link('plans', '返回历史', 'arrow-left') +
          button('exportAnalysis', '导出分析', 'download') +
          button('reuse', '按新库存重算', 'refresh-cw', 'primary'),
      ) +
        panel(
          '保存时的试算条件',
          `<div class="grid3">${Object.entries(paramsNames)
            .map(([k, l]) => kv(l, esc(r.params[k])))
            .join(
              '',
            )}</div><p class="hint">分摊依据　${esc(r.allocation)}　保存时库存 ${kg(r.balance[0])} kg，金额 ${yuan(r.balance[1])} 元</p>`,
        ) +
        resultHTML(r, true),
    );
    drawAnalysis();
    return;
  }
  const list = await api('plans');
  content(
    titleBar(
      '历史方案',
      '快照包含当时的库存成本、报价条件与 35 组敏感性分析。',
      link('pricing', '新建试算', 'plus', 'primary'),
    ) +
      panel(
        '已保存的试算方案',
        list.length
          ? table(
              ['方案名称', '商品', '保本价', '目标价', '预计利润', '保存人', '时间', '操作'],
              list.map((a) =>
                tr(
                  esc(a.title),
                  esc(a.label),
                  a.summary.base_cent,
                  a.summary.target_cent,
                  fmt(a.summary.profit),
                  esc(a.display),
                  a.ts,
                  link('plans/' + a.id, '查看', '', 'text'),
                ),
              ),
            )
          : empty('尚未保存方案，可在保本定价页完成试算后保存。'),
        '',
        'data',
      ),
  );
}
actions.reuse = () => {
  S.reuse = { ...result, mode: product(result.product)?.qty ? 'stock' : 'custom' };
  location.hash = 'pricing/' + result.product;
};
Object.assign(pages, {
  pricing(id, qid) {
    let base = S.reuse;
    S.reuse = null;
    if (qid) {
      const p = product(id);
      base = {
        params: { ...p.defaults, qty: p.qty ? p.qty / 1000 : '' },
        quote: qByProduct(id).find((q) => q.id === +qid),
        mode: p.qty ? 'stock' : 'custom',
      };
    }
    pricing(id, base);
  },

  plans,
});
pages.cases = async () => {
  const items = await api('cases');
  content(
    titleBar(
      '方案对比',
      '仅展示已保存的定价方案。利润按各方案的投入量和试售价计算，不计入实账。',
      (items.length ? button('exportCases', '导出对比 CSV', 'download') : '') +
        link('pricing', '新建试算', 'plus', 'primary'),
    ) +
      panel(
        '已保存方案',
        items.length
          ? table(
              [
                '方案 / 时间',
                '商品',
                '成本来源',
                '投入量 (kg)',
                '单位成本',
                '试售价',
                '保本价',
                '目标价',
                '预计利润 (元)',
                '行情日期',
                '操作',
              ],
              items.map((r) =>
                tr(
                  `<b>${esc(r.title)}</b><br><small>${esc(r.ts)}</small>`,
                  esc(r.label),
                  r.mode === 'stock' ? '库存均价' : '自填成本',
                  fmt(r.params.qty, 3),
                  fmt(r.params.cost, 4),
                  fmt(r.params.price),
                  r.summary.base_cent,
                  r.summary.target_cent,
                  fmt(r.summary.profit),
                  r.quote?.day || '未选用',
                  link('plans/' + r.id, '查看', '', 'text'),
                ),
              ),
            )
          : empty('没有保存的方案。请先在保本定价中填写条件并保存。'),
        '',
        'data',
      ),
  );
};
actions.exportCases = () => api('export/cases', {}, true);
