'use strict';
// 产地、交收和市场数据都按经营品类读取，计算交由后端，客户端只负责预览和展示。
const chainNumber = (label, k, u = '', step = '0.0001', min = 0, extra = '') =>
  field(label, k, '', 'number', `step="${step}" min="${min}" ${extra}`, u);
const cText = (label, k, pl = '', attrs = '') =>
  field(label, k, '', 'text', `placeholder="${esc(pl)}" maxlength="60" ${attrs}`);
const lineGrid = (...parts) => `<div class="grid3">${parts.join('')}</div>`;
const flagName = { A: '官方', E: '估算', I: '插补', X: '外部来源', F: '预测' };
const vol = (v) =>
  v == null ? '未提供' : Number(v) < 10000 ? fmt(v, 2) + ' 吨' : fmt(v / 10000, 2) + ' 万吨';
const volLabel = (v) => (v ? vol(v[0]) + (v[1] ? ' · 估算' : '') : '缺少净重');
const yearChange = (a, b) =>
  !a || !Number(b) ? '缺少可比值' : '同比 ' + (a >= +b ? '+' : '') + fmt((a / b - 1) * 100) + '%';
const sourceLink = (url, name) =>
  `<a class="link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(name)} ↗</a>`;
function chainStats(p) {
  const y = Object.keys(p.production).sort().pop(),
    a = p.production[y],
    t = p.flows['2025'],
    prev = p.flows['2024'];
  return banner([
    [p.crop + ' · 生长阶段', p.cycle.length + ' 个节点', p.cycle[0] + ' 至 ' + p.cycle.at(-1)],
    [
      y + ' 产量 · ' + p.scope,
      vol(a[0]),
      'FAOSTAT · ' + flagName[a[1]] + ' · ' + yearChange(a[0], p.production[+y - 1]?.[0]),
    ],
    ...[
      ['M', '进口'],
      ['X', '出口'],
    ].map(([k, title]) => [
      '2025 ' + title + ' · HS ' + p.hs,
      vol(t[k]?.[0]),
      (t[k]?.[1] ? '估算净重 · ' : '') + yearChange(t[k]?.[0], prev[k]?.[0]),
    ]),
  ]);
}
function supplyData(p) {
  return panel(
    '年度供需数据',
    `<div class="cSources">${table(
      ['中国大陆产量', '统计范围', '吨', '来源'],
      Object.entries(p.production).map(([y, v]) =>
        tr(
          y,
          esc(p.scope),
          fmt(v[0]),
          sourceLink('https://www.fao.org/faostat/en/#data/' + v[2], 'FAOSTAT ' + v[2] + ' · ' + p.fao) +
            ' · ' +
            flagName[v[1]],
        ),
      ),
    )}${table(
      ['中国对世界', '进口净重', '出口净重', '来源'],
      Object.entries(p.flows).map(([y, v]) =>
        tr(
          y,
          volLabel(v.M),
          volLabel(v.X),
          sourceLink(
            `https://comtradeapi.un.org/public/v1/preview/C/A/HS?period=${y}&reporterCode=156&cmdCode=${p.hs}&flowCode=X,M&partnerCode=0&partner2Code=0&customsCode=C00&motCode=0`,
            'UN Comtrade · HS ' + p.hs,
          ),
        ),
      ),
    )}</div><p class="hint">生产统计对应 ${esc(Object.values(p.production)[0][3])}。贸易统计包括${esc(p.trade)}。不同形态、年份和统计范围不可直接相除或相加。数据为年度快照，缺少净重不按零处理。</p>`,
  );
}
function fieldRow(x = {}) {
  return `<div class="cFarmLine">${field('项目 / 原料名', 'label', x.label, 'text', 'maxlength=48 list=farmLabels required') + field('单位', 'unit', x.unit, 'text', 'maxlength=10 required') + num('用量', 'qty', x.qty ?? '', '', '0.0001', '0.0001') + num('单价', 'price', x.price ?? '', '元', '0.0001')}<strong>—</strong>${button('dropFarm', '移除', 'x', 'text')}</div>`;
}
function farmView(f) {
  return (
    `<p class="hint">${esc([f.origin, f.variety, f.sow + ' 至 ' + f.harvest, f.days + ' 天'].join(' · '))}</p>` +
    (f.crop ? `<h3>${esc(f.crop)} · 生产与采后记录</h3>` : '') +
    (f.observations?.length
      ? table(
          ['观察日', '阶段', '现场记录'],
          f.observations.map((x) => tr(esc(x.day), esc(x.stage), esc(x.note))),
        )
      : '') +
    table(
      ['投入项目', '用量', '单价（元）', '小计（元）'],
      f.lines.map((x) => tr(esc(x.label), esc(x.qty + ' ' + x.unit), esc(x.price), esc(x.amount))),
    ) +
    lineGrid(
      kv('总投入', fmt(f.total) + ' 元'),
      kv('亩均投入', fmt(f.perMu) + ' 元'),
      kv('原料亩产', fmt(f.yieldMu, 3) + ' 斤'),
      kv('主品出率', fmt(f.yieldRate) + '%'),
      kv('副产品抵扣', fmt(f.credit) + ' 元'),
      kv('净成本', fmt(f.unit, 6) + ' 元/斤'),
    ) +
    `<p class="hint">${esc(f.area)} 亩 · 原料 ${esc(f.raw)} 斤 · 主品 ${esc(f.output)} 斤 · ${esc(f.note)}</p>`
  );
}
function editFarm(p, fn) {
  const t = nonce();
  const form = formModal(
    '登记生产档案 · ' + p.name,
    box(esc(p.inputs)) +
      lineGrid(
        cText('档案名称', 'title', '地块与季次', 'required'),
        cText('产地 / 地块', 'origin', '', 'required'),
        cText('种植品种', 'variety', '按种源记录', 'required maxlength=32'),
        dateInput('播种 / 当季开始日', 'sow', ''),
        dateInput('采收日', 'harvest', ''),
        num('种植面积', 'area', '', '亩', '.001', '.001'),
      ) +
      field('种源批号、肥料配方与生产说明', 'note', '', 'text', 'maxlength=240') +
      `${select(
        '原料路线',
        'crop',
        Object.keys(p.stages)
          .map((n) => opt(n, n, p.crop))
          .join(''),
      )}<details class="cFold aObsWrap"><summary>生长与采后观察 <small>选填 · 可多次记录同一阶段</small></summary><div id="aObservations"></div>${button('aAddObs', '添加现场记录', 'plus', 'soft small')}<p class="hint">只填写本批实际日期与观察结果，采后记录可晚于采收日。更换路线前请先移除已填记录。</p></details>` +
      `<div class="cardhead"><h3>种植与加工投入</h3>${button('addFarm', '增加投入', 'plus', 'small')}</div><datalist id="farmLabels">${nOpts(['种子 / 苗木', '化肥', '农药', '土地租金', '灌溉', '机械', '人工', '烘干', '加工', '包装', '折旧', '其他'])}</datalist><div id="cMaterials">${fieldRow({ label: '种子 / 苗木' }) + fieldRow({ label: '化肥' })}</div><p class="hint">按本批总用量填写，整笔费用可按 1 笔录入。多年生作物填写当季分摊额。</p>` +
      lineGrid(
        num('收获原料总重', 'raw', '', '斤', '.001', '.001'),
        num(p.name + ' 净产量', 'output', '', '斤', '.001', '.001'),
        chainNumber('副产品净收入', 'credit', '元', '.01'),
      ) +
      `<div id="fieldPreview" class="totalLine"></div>`,
    async (d) => {
      const inputs = $$('.cFarmLine', form).map((el) =>
        Object.fromEntries($$('input', el).map((x) => [x.name, x.value])),
      );
      const r = await api('chain/field', {
        commodity: p.name,
        title: d.title,
        origin: d.origin,
        variety: d.variety,
        sow: d.sow,
        harvest: d.harvest,
        area: d.area,
        note: d.note,
        crop: form.elements.crop.value,
        observations: $$('.aObs', form).map((row) => ({
          stage: $('select', row).value,
          day: $('[name=obsDay]', row).value,
          note: $('[name=obsNote]', row).value,
        })),
        raw: d.raw,
        output: d.output,
        credit: d.credit,
        inputs,
        token: t,
      });
      closeModal();
      await fn(r.id);
      toast('已保存生产档案');
    },
    '保存生产档案',
    true,
  );
  const preview = () => {
    let cost = 0;
    for (const el of $$('.cFarmLine', form)) {
      const v = +$('[name=qty]', el).value * +$('[name=price]', el).value;
      cost += v;
      $('strong', el).textContent = fmt(v);
    }
    const d = formData(form);
    const days = (dat(d.harvest) - dat(d.sow)) / 86400000;
    $('#fieldPreview').textContent =
      `周期 ${days > 0 ? days + ' 天' : '待核对'}　总投入 ${fmt(cost)} 元　主品净成本 ${+d.output > 0 ? fmt((cost - d.credit) / d.output, 6) + ' 元/斤' : '待核对'}`;
  };
  const crop = form.elements.crop;
  actions.aAddObs = () => {
    if ($$('.aObs', form).length >= 60) return toast('最多记录 60 次观察');
    crop.disabled = true;
    $('#aObservations').insertAdjacentHTML(
      'beforeend',
      `<div class="aObs">${select('观察阶段', 'obsStage', p.stages[crop.value].map((n) => opt(n, n)).join('')) + dateInput('观察日', 'obsDay', '') + field('实测记录', 'obsNote', '', 'text', 'required maxlength=180') + button('aDropObs', '移除', 'x', 'text')}</div>`,
    );
  };
  actions.aDropObs = (_, b) => {
    b.closest('.aObs').remove();
    crop.disabled = !!$('.aObs', form);
  };
  actions.addFarm = () => {
    $('#cMaterials').insertAdjacentHTML('beforeend', fieldRow());
    preview();
  };
  actions.dropFarm = (_, b) => {
    b.closest('.cFarmLine').remove();
    preview();
  };
  form.oninput = preview;
  preview();
}
const cCheck = (label, i, custom = false) =>
  `<div class="cCheck" data-label="${esc(label)}">${custom ? cText('补充指标', 'cKey' + i, '写明单位') : `<b>${esc(label)}</b>`}${chainNumber('最低值', 'lo' + i) + chainNumber('最高值', 'hi' + i) + chainNumber('实测值', 'v' + i)}<label class="strict"><input type="checkbox" name="strict${i}">不含上限</label></div>`;
function standardsView(p) {
  return `<div class="cRefs"><b>国家标准查阅</b>${p.standards.map((x) => `<div>${sourceLink('https://openstd.samr.gov.cn/bzgk/std/newGbInfo?hcno=' + x.hcno, x.no + ' ' + x.title)}<small>${esc(x.start)} 实施</small></div>`).join('')}<p class="hint">按适用日期和产品范围核对。取样、检验及储运方法仅供相应环节参考，交割以适用合约细则为准。</p></div>`;
}
function qualitySection(p) {
  const pk = p.name === '花生米';
  const reference = pk
    ? `<div class="cRule">${sourceLink('https://www.czce.com.cn/cn/content_file/flfg/zcjywgz/pzxz/2026/11/17afd7ea24ef4614829103bebc742d67.pdf', '郑商所花生仁细则 · 仅 PK2711 及以后')}${button('applyPK', '填入基准数值', '', 'small')}</div><p class="hint">含油率按湿基，酸价按脂肪计。另核对色泽、气味、筛板、卫生及替代品条款。应用将覆盖对应上下限。</p>`
    : '';
  return `<details class="cFold" id="cQuality"><summary>交割标准与验收 <small>${esc(p.direct || '现货合同')} · 实测对照</small></summary><p class="hint">${p.direct ? esc(S.symbols[p.direct][0] + ' · ' + S.symbols[p.direct][1]) + '，以适用月份业务细则及指定检验结果为准。' : '按买卖双方约定的规格和交收条件填写。'}仅比较所填数值，不能据此认定可交割。</p>${standardsView(p)}${field('合同、标准编号、版本与交收地点', 'standard', '', 'text', 'maxlength=150')}${reference}<div id="checkLines">${p.checks.map((x, i) => cCheck(x, i)).join('')}</div>${button('addCheck', '增加指标', 'plus', 'small')}</details>`;
}
function cTrialForm(data, id) {
  const { profile: p, stock, fields, market, quotes } = data;
  const mode = stock.length ? 'stock' : fields.length ? 'field' : 'buy';
  return `<form id="cTrial"><h2>成本与报价</h2>${lineGrid(select('成本来源', 'mode', opt('buy', '拟收购', mode) + (stock.length ? opt('stock', '在库批次', mode) : '') + (fields.length ? opt('field', '自产 / 自加工', mode) : '')), num('投入净重', 'qty', '', '斤', '.001', '.001'), num('到仓单价', 'cost', '', '元/斤', '.000001', '.000001'))}
 <div data-mode="stock">${select('在库批次 · 可选部分重量', 'lot', stock.map((x) => opt(x.id, `B${x.id} · ${x.variety || '未记品种'} · ${x.grade} · ${jin(x.qty)} 斤`, id)).join(''))}</div><div data-mode="field">${select('生产档案', 'fieldId', fields.map((x) => opt(x.id, x.title + ' · ' + x.variety + ' · ' + x.unit + ' 元/斤')).join(''))}</div><p id="modeNote" class="hint"></p>
 ${lineGrid(cText('种植品种', 'variety', '按供货单填写', 'list=cVarieties'), cText('等级 / 分类', 'grade', '可自填', 'list=cGrades'), cText('用途', 'use', '可自填', 'list=cUses'))}<datalist id="cVarieties">${nOpts([...new Set([...fields, ...stock, ...data.varieties].map((x) => x.variety).filter(Boolean))])}</datalist><datalist id="cGrades">${nOpts(p.grades)}</datalist><datalist id="cUses">${nOpts(p.use)}</datalist>
 ${lineGrid(cText('原产地', 'origin'), select('报价依据', 'reference', opt('manual', '手工报价') + opt('spot', '同品种现货') + opt('deal', '本店历史出货') + opt('wholesale', '市场净重行情') + (p.direct ? opt('future', '期货结算 + 基差') : '') + opt('export', '出口美元报价')), `<div data-ref="manual">${num('净重售价', 'price', '', '元/斤', '.0001', '.0001')}</div>`)}
 <div data-ref="manual export" class="grid2">${field('报价日期', 'quoteDay', '', 'date', `max="${S.today}"`) + cText('报价来源', 'source', '可记录市场与档口')}</div>
 <div data-ref="future">${select('已保存的对应月份合约', 'quote', opt('', '选择日期与来源') + quotes.map((x) => opt(x.id, `${x.day} · ${x.contract} · ${yuan(x.settle)} 元/吨 · ${x.source}`)).join(''), 'required') + chainNumber('假设基差 · 现货减期货', 'basis', '元/吨', '.01', -1000000, 'required')}<p class="hint">按每吨 2,000 斤换算。历史结算用于情景分析，请核对日期和月份。${link('futures', '管理期货行情', '', 'text')}</p></div>
 <div data-ref="wholesale">${select('已保存的同名净重行情 · 元/斤', 'marketId', opt('', '选择产地、规格和日期') + data.wholesale.map((x) => opt(x.id, `${x.day} · ${x.origin} · ${x.spec} · ${fmt(x.avg / 200, 4)} · ${x.source}`)).join(''), 'required')}<p class="hint">请按原始报价填写产地和等级。规格包含品种时，用「品种 · 等级」匹配。${link('market', '管理市场行情', '', 'text')}</p></div>
 <div data-ref="deal">${select('本店出货日 · 按品种与等级加权', 'deal', opt('', '选择本店出货记录') + market.map((x, i) => (x.kind === '成交' ? opt(i, `${x.day} · ${x.grade} · ${fmt(x.price / 200000, 4)} 元/斤`) : '')).join(''), 'required')}<p class="hint">仅用于还原当日出货报价，退货后实际净额见供需与成交。</p></div>
 <div data-ref="spot">${select(
   '规格须与品种、等级一致',
   'spot',
   opt('', '选择已保存的现货') +
     market
       .filter((x) => x.id)
       .map((x) => opt(x.id, `${x.day} · ${x.grade} · ${fmt(x.price / 200000, 4)} 元/斤 · ${x.source}`))
       .join(''),
   'required',
 )}<p class="hint">有品种时按「品种 · 等级」匹配。${link('futures', '登记现货', '', 'text')}</p></div>
 <div data-ref="export">${lineGrid(num('合同单价', 'usd', '', '美元/吨', '.0001', '.0001'), num('结汇汇率', 'fx', '', '元/美元', '.000001', '.000001'), cText('目的地与贸易条款', 'route', '按出口合同填写', 'required'))}<p class="hint">请在后续费用中补齐本方承担的报关、检疫、运输和保险费。</p></div>
 <details class="cFold" id="cCondition"><summary>${p.canDry ? '烘干折重与分选' : '分选与剔除'} <small>仅计后续处理</small></summary>
 ${p.canDry ? lineGrid(chainNumber('实测水分', 'wet', '%', '.01', 0, 'max="99.99"'), chainNumber('目标水分', 'dry', '%', '.01', 0, 'max="99.99"'), chainNumber('每吨降一个点', 'dryFee', '元')) + `<p class="hint">湿基折重 = 投入斤 × (100 − 实测水分) ÷ (100 − 目标水分)。烘干按投入吨数和降低的百分点计费。已按标准水分折重的货物请留空。</p>` : ''}
 <div class="grid2">${chainNumber('分选剔除率', 'cleanLoss', '%', '.01', 0, 'max="99.99"') + chainNumber('分选单价', 'sorting', '元/投入吨')}</div><p class="hint">按${p.canDry ? '降水后' : '投入'}重量扣除无法销售的废弃物。能出售的次级品应分级记账。其他损耗按分选后重量计算，不再重复扣除。</p></details>
 ${lineGrid(chainNumber('其他损耗率', 'loss', '%', '.01', 0, 'max=99.99'), chainNumber('销售扣费率', 'rate', '%', '.01', 0, 'max=99.99'), chainNumber('目标销售利润率', 'margin', '%', '.01', 0, 'max=99.99'))}
 <details class="cFold"><summary>仓储、资金和经营费用 <small>仅填未入账部分</small></summary>${lineGrid(chainNumber('在库天数', 'days', '天', '1'), chainNumber('仓储日单价', 'storage', '元/吨'), chainNumber('冷藏附加费', 'cold', '元/吨·天'), chainNumber('销售后回款', 'delay', '天', '1'), chainNumber('年资金费率', 'annual', '%'), chainNumber('包装费', 'pack', '元/斤'), chainNumber('其他销售变费', 'unit', '元/斤'), ...Object.entries(data.fees).map(([k, v]) => chainNumber(v, k, '元', '.01')))}<p class="hint">仓储、冷藏按投入吨数和在库天数计。仓租已含制冷时，冷藏附加费留空。资金按投入货值 × 年费率 ×（在库天数 + 回款天数）÷ 365 计。包装和销售变费按可售斤数计。退货填不可收回的运费、整理费等，退回后可再售的货物不算损耗。</p></details>
 ${qualitySection(p)}
 <details class="cFold"><summary>品种、品质与供需调价 <small>正数加价，负数减价</small></summary>${lineGrid(
   ...[
     ['品种升贴', 'premium'],
     ['质量升贴', 'qualityAdj'],
     ['供需影响', 'supply'],
   ].map(([l, k]) => chainNumber(l, k, '元/斤', '.0001', -1000000)),
 )}${field('调价依据 · 有调整时必填', 'reason', '', 'text', 'maxlength=200 placeholder="记录合同条款、同日价差或供需判断"')}<p class="hint">年产量和进出口供判断供需方向。请据实填写可解释的价差，避免重复计入已有基差。</p></details>
 <p class="hint">选填费用与比例留空按零试算。结果仅作分析，不改变库存或账面利润。</p><div role="alert" class="formerror"></div><button class="btn primary full" type="submit">${icon('calculator')}计算保本与收益</button></form>`;
}
function cReport(r, saved = false) {
  const s = r.summary,
    ok = r.outcome !== '低于保本' && +s.profit >= 0 && !['偏离', '待检测'].includes(r.status);
  const paths = { stock: '在库 B' + r.lot?.id, field: r.farm?.title, buy: '拟收购' };
  const changeRows = r.changes.map((x) =>
    tr(
      esc(x.label) + (x.baseline ? ' · 基准' : ''),
      fmt(x.value, 4),
      x.base,
      x.target,
      fmt(x.profit),
      fmt(x.bq, 3),
    ),
  );
  const detail = Object.entries(r.pieces)
    .filter(([, v]) => +v > 0)
    .map(([k, v]) => [k, +v]);
  return `<div class="cAnswer ${ok ? '' : 'cAttention'}"><div class="gEnds"><b>${esc(r.outcome)}</b><span>${esc([r.commodity, r.variety, r.grade].filter(Boolean).join(' · '))}</span></div><div class="grid2"><div>保本价（元/斤）<strong>${r.base}</strong></div><div>目标价（元/斤）<strong>${r.target}</strong></div></div>${kv('预计利润', fmt(s.profit) + ' 元')}${kv('保本投入单价上限', r.ceiling + ' 元/斤')}${r.exportFloor ? kv('保本出口报价', r.exportFloor + ' 美元/吨') : ''}</div>
 <div class="actions">${button('chainExport', '导出分析', 'download', 'small', r.id || '')}${saved ? '' : onlyWrite(button('saveChain', '保存方案', 'bookmark', 'primary small'))}</div>
 <p class="hint">${esc([paths[r.mode], r.origin, r.use, r.quoteDay, r.source].filter(Boolean).join(' · '))}</p>
 ${r.marketBand ? box(`市场调整后报价 ${r.marketBand.low} – ${r.marketBand.high} 元/斤。可保本区间 ${r.marketBand.interval}。${r.marketBand.goal ? '市场上限可达目标。' : '市场上限低于目标。'}`, r.marketBand.goal ? '' : 'warn') : ''}
 ${r.mode === 'stock' && r.farm ? box(`主批关联生产档案 F${r.farm.id} · ${esc(r.farm.title)}，产地成本 ${r.farm.unit} 元/斤，仅用于溯源。`) : ''}
 ${kv('投入 / 可售', `${fmt(r.args.qty, 3)} / ${fmt(s.s, 3)} 斤`) + kv('试售净重单价', fmt(r.price, 6) + ' 元/斤') + kv('预计销售额', fmt(s.revenue) + ' 元') + kv('销售利润率', fmt(s.margin) + '%') + kv('单位贡献毛益', fmt(s.cm, 4) + ' 元/斤') + kv('覆盖固定费的保本量', s.bq === null ? '单位贡献不足' : fmt(s.bq, 3) + ' 斤') + kv('收回整批投入所需销量', s.recovery === null ? '无可行销量' : fmt(s.recovery, 3) + ' 斤') + kv(r.flow ? '销量安全边际率（固定费口径）' : '安全边际率', s.safety === null ? '—' : fmt(s.safety) + '%')}
 ${r.priceBuffer != null ? kv('整批售价安全边际', fmt(r.priceBuffer, 4) + '%') + '<p class="hint">整批售价安全边际按（试售价 − 未取整保本价）÷ 试售价计算。负数表示仍需提价。固定费为零时，销量安全边际不能用来判断可降价空间。</p>' : ''}
 ${r.outcome === '低于保本' || +s.profit < 0 ? box('按本次报价售完仍会亏损。请核对采购成本、损耗和渠道费用，或重新议价。', 'warn') : ''}
 ${
   r.flow
     ? `<details class="cFold" open id="cFlow"><summary>重量变化 <small>综合减重 ${fmt(r.flow.loss, 4)}%</small></summary>
 ${kv('投入净重', fmt(r.args.qty, 3) + ' 斤') + (r.details.wet != null ? kv('实测 → 目标水分', esc(r.details.wet) + '% → ' + esc(r.details.dry) + '%') + kv('脱水 / 余重', fmt(r.flow.water, 3) + ' / ' + fmt(r.flow.dried, 3) + ' 斤') : '') + kv('剔除 / 余重', fmt(r.flow.discard, 3) + ' / ' + fmt(r.flow.cleaned, 3) + ' 斤') + kv('其他损耗 / 最终可售', fmt(r.flow.other, 3) + ' / ' + fmt(s.s, 3) + ' 斤') + kv('合计减重', fmt(r.flow.total, 3) + ' 斤')}
 <p class="hint">重量仅在展示时取三位小数。${r.details.annual ? `资金占用按在库 ${esc(r.details.days || 0)} 天和回款 ${esc(r.details.delay || 0)} 天计算。` : ''}</p></details>`
     : ''
 }
 <details class="cFold" open><summary>费用构成 <small>含销售扣费</small></summary>${bars(detail, true)}</details>
 <details class="cFold" ${r.status === '偏离' || r.status === '待检测' ? 'open' : ''}><summary>验收与调整 <small>${esc(r.status)}</small></summary><p>${esc(r.standard || '未登记标准')}</p>${
   r.checks.length
     ? table(
         ['指标', '范围', '实测', '比对'],
         r.checks.map((x) =>
           tr(
             esc(x.label),
             [
               x.lo == null ? '' : '≥' + Number(x.lo),
               x.hi == null ? '' : (x.strict ? '＜' : '≤') + Number(x.hi),
             ].join(' '),
             x.actual == null ? '—' : Number(x.actual),
             esc(x.result),
           ),
         ),
       )
     : ''
 }${kv('报价基价', r.initial) + kv('品种 / 品质 / 供需', `${r.premium} / ${r.qualityAdj} / ${r.supply}`) + kv('供需调价前利润', fmt(r.beforeSupply) + ' 元')}<p class="hint">${esc(r.reason)}</p></details>
 <details class="cFold"><summary>敏感性分析 <small>7 项因素 × 5 档</small></summary><p class="hint">${r.flow ? '单项变化时，按投入量和货值计费的项目随之重算。综合减重率独立变化时，烘干单价和降水点数保持不变。' : '每次只改变一项，其他综合参数固定。'}重量用斤，价格用元/斤。各档仅为假设。</p>${table(['因素', '取值', '保本价', '目标价', '利润', '保本量'], changeRows)}</details>
 ${saved ? supplyData(r.spec) + (r.farm ? farmView(r.farm) : '') : ''}`;
}
function cHistory(data) {
  return data.plans.length
    ? table(
        ['保存时间', '方案', '品种 / 等级', '成本保本价', '试售价', '预计利润（元）', ''],
        data.plans.map((x) =>
          tr(
            esc(x.ts),
            esc(x.title),
            esc([x.variety, x.grade].filter(Boolean).join(' · ')),
            x.base,
            x.price,
            fmt(x.profit),
            button('openChain', '查看', '', 'text', x.id) +
              button('copyQuality', '沿用标准', '', 'text', x.id) +
              button('chainExport', '导出', '', 'text', x.id),
          ),
        ),
      )
    : empty('还没有保存本品类的定价方案');
}
function cFarms(data) {
  return data.fields.length
    ? table(
        ['档案', '地块', '品种', '产量（斤）', '净成本（元/斤）', ''],
        data.fields.map((f) =>
          tr(
            esc(f.title),
            esc(f.origin),
            esc(f.variety),
            fmt(f.output, 3),
            f.unit,
            button('openFarm', '明细', '', 'text', f.id) +
              button('useFarm', '带入定价', '', 'text', f.id),
          ),
        ),
      )
    : noData(
        '还没有生产档案',
        '按季登记种苗、肥料、农机、人工、产量和加工出率。',
        onlyWrite(button('newFarm', '登记生产档案', 'plus', 'soft')),
      );
}
function cIntro(p) {
  return (
    link(aRoute(p.name, p.crop), '查看实拍图、阶段识别与采收记录', 'book-open', 'soft') +
    Object.entries(p.stages)
      .map(
        ([crop, stages]) =>
          `<h3 class="aRouteName">${esc(crop)}</h3><div class="cPath">${stages.map((x, i) => `<div><span>${String(i + 1).padStart(2, '0')}</span>${esc(x)}</div>`).join('')}</div>`,
      )
      .join('') +
    `<p class="hint">${esc(p.inputs)}</p><div class="cSteps">${[
      ['采后与加工', p.process],
      ['商品分级', p.grades.join('、')],
      ['用途与渠道', p.use.join('、')],
      ['交收核对', p.checks.join('、')],
      ['出口', `HS ${p.hs} · ${p.trade}。确认目的地准入、检验检疫、贸易条款、结汇和物流。`],
    ]
      .map(([label, value]) => `<div><b>${label}</b><span>${esc(value)}</span></div>`)
      .join('')}</div>`
  );
}
const formulaIntro = () =>
  `<div class="cGuide"><h3>单批保本怎么算</h3><p>可售量 = 折重后净重 ×（1 − 分选剔除率）×（1 − 其他损耗率）</p><p>批次总成本 = 货值 + 可售量 × 每斤变费 + 分摊费用 + 烘干、分选、仓储、冷藏及资金费用</p><p>保本价 = 批次总成本 ÷ 可售量 ÷（1 − 销售扣费率）</p><p>目标价在分母里再扣除目标销售利润率。保本价向上保留四位小数。</p></div>`;
pages.chain = async (encoded, id) => {
  const chosen = encoded ? decodeURIComponent(encoded) : grainCurrent();
  const name = hasChain(chosen) ? chosen : '花生米';
  grainChoice = name;
  const data = await api('chain?' + new URLSearchParams({ commodity: name })),
    p = data.profile;
  const preferred = Object.keys(p.stages).find(
    (c) => id === 'farm-' + encodeURIComponent(c) || id === 'price-' + encodeURIComponent(c),
  );
  if (preferred) {
    p.crop = preferred;
    p.cycle = p.stages[preferred];
  }
  const tabNames = { price: '单批定价', farm: '种植与加工', data: '供需与成交', history: '方案对比' };
  const add = onlyWrite(button('newFarm', '登记生产档案', 'plus', 'soft'));
  const varieties = panel(
    '分品种购销与结存',
    table(
      ['品种', '等级', '净收购斤', '均价元/斤', '净出货斤', '均价元/斤', '结存斤'],
      data.varieties.map((x) =>
        tr(
          esc(x.variety || '未记录'),
          esc(x.grade),
          jin(x.purchase),
          x.purchase > 0 ? fmt((10 * x.paid) / x.purchase, 4) : '—',
          jin(x.sold),
          x.sold > 0 ? fmt((10 * x.income) / x.sold, 4) : '—',
          jin(x.balance),
        ),
      ),
    ) +
      '<p class="hint">累计购销量和货款已扣退货。均价按净重加权，运杂费另计。结存含期初、加工和报损。</p>',
  );
  const markets = table(
    ['日期', '品种 / 等级', '类型', '来源', '元/斤'],
    data.market.map((x) =>
      tr(esc(x.day), esc(x.grade), esc(x.kind), esc(x.source), fmt(x.price / 200000, 4)),
    ),
  );
  content(
    titleBar(
      '产业链定价',
      '从种植投入和交收条件推算售价，按市斤核算。',
      `<select id="chainSelect" aria-label="定价商品">${grainProfiles()
        .filter((x) => hasChain(x.name))
        .map((x) => opt(x.name, x.name, name))
        .join('')}</select>` +
        link(aRoute(name, p.crop), '图文教程', 'book-open') +
        link('nutProfit', '出成与余货保本', 'chart-line') +
        add,
    ) +
      chainStats(p) +
      `<div class="cHead"><div id="cTabs">${tabs('cTab', tabNames, 'price')}</div>${profileTag(p)}<small>中国年度数据 · ${esc(p.trade)}，品种共用统计口径</small></div>
 <section data-cpanel="price" class="cPair"><div class="card">${cTrialForm(data, id)}</div><div class="card cSide"><div class="cardhead"><h2>定价结果</h2>${badge('试算 · 不入账', 'muted')}</div>${pricingDesk.fold()}<div id="cResults"></div></div></section>
 <section data-cpanel="farm" hidden>${panel(esc(p.crop) + ' · 生长与流通', cIntro(p) + standardsView(p), add) + panel('生产档案', `<div id="cFarms">${cFarms(data)}</div>`)}</section>
 <section data-cpanel="data" hidden>${supplyData(p) + varieties + panel('本店原始出货与现货净价', markets, link('futures', '查看期现分析', 'trending-up', 'soft'))}</section>
 <section data-cpanel="history" hidden>${panel('本品类方案 · 元/斤', `<div id="cSaved">${cHistory(data)}</div>`)}</section>`,
  );
  $('#chainSelect').onchange = (e) => {
    location.hash = 'chain/' + encodeURIComponent(e.target.value);
  };
  const tab = (k) => {
    $('#cTabs').innerHTML = tabs('cTab', tabNames, k);
    $$('[data-cpanel]').forEach((el) => (el.hidden = el.dataset.cpanel !== k));
  };
  actions.cTab = tab;
  if (id === 'farm' || (preferred && id.startsWith('farm-'))) tab('farm');
  const advisor = pricingDesk.mountChat();
  const form = $('#cTrial'),
    f = (k) => form.elements.namedItem(k);
  let trial = null,
    rev = 0,
    stale = false;
  const emptyResult =
    noData(
      '等待本批成本和报价',
      '选择成本来源，填写重量与报价后计算。',
      button('cTab', '查看种植链路', 'wheat', 'soft', 'farm'),
    ) +
    formulaIntro() +
    box('多次出货后要算累计回本，可在「余货保本」带入已实现利润与未售库存。');
  const invalidate = () => {
    advisor.reset();
    rev++;
    trial = null;
    $('.formerror', form).textContent = '';
    if (!stale) {
      $('#cResults').innerHTML = emptyResult;
      stale = true;
    }
  };
  const modeUpdate = () => {
    const m = f('mode').value,
      lot = data.stock.find((x) => x.id == f('lot').value),
      farm = data.fields.find((x) => x.id == f('fieldId').value),
      x = m === 'stock' ? lot : m === 'field' ? farm : null;
    $$('[data-mode]', form).forEach((el) => {
      el.hidden = el.dataset.mode !== m;
      $('select', el).disabled = el.hidden;
    });
    for (const k of ['origin', 'variety', 'grade', 'use', 'cost', 'qty']) {
      f(k).value = '';
      f(k).readOnly =
        (m !== 'buy' && ['cost', 'variety', 'origin'].includes(k)) || (m === 'stock' && k === 'grade');
    }
    f('cost').required = m === 'buy';
    f('qty').removeAttribute('max');
    p.checks.forEach((l, i) => (f('v' + i).value = m === 'stock' ? (lot.quality[l] ?? '') : ''));
    if (x) {
      f('qty').value = m === 'stock' ? x.qty / 1000 : x.output;
      f('qty').max = f('qty').value;
      f('cost').value = m === 'stock' ? ((x.cost * 10) / x.qty).toFixed(6) : x.unit;
      f('variety').value = x.variety;
      f('origin').value = x.origin || '';
      f('grade').value = x.grade || '';
      f('use').value = x.destination || '';
    }
    $('#modeNote').textContent =
      m === 'stock'
        ? '按剩余账面成本同比例结转。已计入的运费和加工费不再填。'
        : m === 'field'
          ? '按实际投入减去副产品净收入，再按主品产量分摊。'
          : '到仓单价包含收购价和已付采购费用。自种成本可在生产档案中查看。';
    invalidate();
  };
  const refUpdate = () => {
    $$('[data-ref]', form).forEach((el) => {
      el.hidden = !el.dataset.ref.split(' ').includes(f('reference').value);
      $$('input,select', el).forEach((x) => (x.disabled = el.hidden));
    });
    invalidate();
  };
  f('mode').onchange = f('lot').onchange = f('fieldId').onchange = modeUpdate;
  f('reference').onchange = refUpdate;
  modeUpdate();
  refUpdate();
  form.oninput = invalidate;
  form.onchange = invalidate;
  form.addEventListener(
    'invalid',
    (e) => {
      const fold = e.target.closest('details');
      if (fold) fold.open = true;
    },
    true,
  );
  actions.applyPK = () => {
    const preset = {
      '含油率%': [45, 46, true],
      '水分%': ['', 9],
      '杂质%': ['', 1],
      '酸价mgKOH/g': ['', 1.5],
      '霉变粒%': ['', 1],
      '7mm筛上%': [60, ''],
      '5.5mm筛下%': ['', 20],
    };
    p.checks.forEach((l, i) => {
      if (preset[l]) {
        const [a, b, c] = preset[l];
        f('lo' + i).value = a;
        f('hi' + i).value = b;
        f('strict' + i).checked = !!c;
      }
    });
    f('standard').value = '郑商所〔2026〕171号 PK2711及后续 · 基准交割品数值初筛';
    invalidate();
  };
  actions.addCheck = () => {
    const n = $$('.cCheck', form).length;
    if (n >= 60) return toast('最多 60 项');
    $('#checkLines').insertAdjacentHTML('beforeend', cCheck('', n, true));
    invalidate();
  };
  actions.newFarm = () =>
    editFarm(p, async (newId) => {
      const r = await api('chain/field/' + newId);
      data.fields.unshift(r);
      S.farmLinks.unshift(r);
      $('#cFarms').innerHTML = cFarms(data);
      if (!$('option[value=field]', f('mode'))) f('mode').add(new Option('自产 / 自加工', 'field'));
      f('fieldId').add(new Option(r.title + ' · ' + r.variety + ' · ' + r.unit + ' 元/斤', r.id));
      tab('farm');
    });
  actions.openFarm = async (i) => {
    const r = await api('chain/field/' + i);
    modal(
      r.title,
      farmView(r) + `<footer>${button('useFarm', '带入定价', '', 'primary', i)}</footer>`,
      true,
    );
  };
  actions.useFarm = (i) => {
    closeModal();
    f('mode').value = 'field';
    f('fieldId').value = i;
    modeUpdate();
    tab('price');
  };
  actions.copyQuality = async (i) => {
    const r = await api('chain/plan/' + i);
    if (!form.isConnected || r.commodity !== name) return;
    f('standard').value = r.standard;
    const source = r.checks.filter((x) => x.lo != null || x.hi != null);
    const names = [...p.checks, ...source.filter((x) => !p.checks.includes(x.label)).map((x) => x.label)];
    const actual = new Map(
      $$('.cCheck', form).map((el, i) => [el.dataset.label || f('cKey' + i)?.value, f('v' + i).value]),
    );
    $('#checkLines').innerHTML = names.map((n, i) => cCheck(n, i)).join('');
    names.forEach((n, i) => {
      const c = source.find((x) => x.label === n);
      f('lo' + i).value = c?.lo ?? '';
      f('hi' + i).value = c?.hi ?? '';
      f('strict' + i).checked = !!c?.strict;
      f('v' + i).value = actual.get(n) || '';
    });
    closeModal();
    invalidate();
    tab('price');
    $('#cQuality').open = true;
    $('#cQuality').scrollIntoView({ block: 'center' });
    toast('已沿用交收条件，实测值请按本批复核');
  };
  actions.openChain = async (i) => {
    const r = await api('chain/plan/' + i);
    modal(r.title, `<div class="cSide">${cReport(r, true)}</div>`, true);
  };
  actions.chainExport = (i) => api('chain/export', i ? { planId: i } : trial, true);
  actions.saveChain = () => {
    if (!trial) return;
    const payload = trial;
    formModal(
      '保存定价快照',
      cText('方案名称', 'title', '填写客户、用途或渠道', 'required'),
      async (d) => {
        const a = await api('chain/plan', { ...payload, title: d.title });
        closeModal();
        const r = await api('chain/plan/' + a.id);
        data.plans.unshift({ ...r, profit: r.summary.profit });
        $('#cSaved').innerHTML = cHistory(data);
        toast('已保存，可在方案对比中查看');
      },
      '保存',
    );
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    advisor.reset();
    const v = ++rev,
      d = formData(form),
      b = $('[type=submit]', form);
    d.commodity = name;
    if (preferred) d.crop = preferred;
    d.token = nonce();
    d.checks = $$('.cCheck', form)
      .map((el, i) => ({
        label: el.dataset.label || d['cKey' + i],
        lo: d['lo' + i],
        hi: d['hi' + i],
        strict: !!d['strict' + i],
        actual: d['v' + i],
      }))
      .filter((x) => x.label || x.lo || x.hi || x.actual);
    if (d.reference === 'deal') {
      const ref = data.market[+d.deal];
      d.dealDay = ref.day;
      d.dealPrice = ref.price;
    }
    if (d.mode === 'stock') {
      const x = data.stock.find((x) => x.id == d.lot);
      d.available = x.qty;
      d.book = x.cost;
    }
    makeBusy(b, true);
    try {
      const r = await api('chain/trial', d);
      if (v !== rev || !form.isConnected) return;
      trial = d;
      stale = false;
      $('#cResults').innerHTML = cReport(r);
      advisor.set(r, 'grain');
      $('.formerror', form).textContent = '';
      $('.cSide').scrollIntoView({ block: 'start', behavior: 'smooth' });
    } catch (e) {
      if (v === rev && form.isConnected) $('.formerror', form).textContent = e.message;
    } finally {
      makeBusy(b, false);
    }
  };
  if (id === 'quick') {
    const draft = pricingDesk.takeGrain(name);
    if (!draft) return;
    if (
      draft.mode === 'stock' &&
      !data.stock.some((x) => x.id == draft.lot && x.qty === draft.available && x.cost === draft.book)
    ) {
      $('.formerror', form).textContent = '库存已变化，请重新选择批次并核对成本。';
      return;
    }
    f('mode').value = draft.mode;
    if (draft.mode === 'stock') f('lot').value = draft.lot;
    modeUpdate();
    for (const k of [
      'qty',
      'price',
      'loss',
      'margin',
      'unit',
      'fixed',
      'rate',
      ...(draft.mode === 'buy' ? ['cost'] : []),
    ])
      f(k).value = draft[k] ?? '';
    if (+draft.unit || +draft.fixed) f('fixed').closest('details').open = true;
    form.requestSubmit();
  }
};
