'use strict';
// 工序模板只给出可编辑的产出名称，重量、价格和基差均由经办人确认。
function processOptions(name) {
  const base = S.profiles[name].template || name;
  const modes = {
    筛选分级: [
      [name, ''],
      [name, ''],
    ],
  };
  const add = (k, items) => {
    modes[k] = items.map((n) => [n, '']);
  };
  if (['大豆', '黄豆', '进口大豆', '黑豆', '青豆'].includes(base)) add('压榨', ['豆油', '豆粕', '豆皮']);
  if (base.endsWith('芝麻')) add('压榨', ['芝麻油', '芝麻饼']);
  if (base === '花生米') add('压榨', ['花生油', '花生饼']);
  if (base === '花生果') add('脱壳', ['花生米', '花生壳']);
  if (base === '油菜籽') add('压榨', ['菜籽油', '菜籽粕']);
  if (['稻谷', '粳稻', '早籼稻', '晚籼稻', '糯稻'].includes(base))
    add('碾米', [base === '粳稻' ? '粳米' : base === '糯稻' ? '糯米' : '大米', '碎米', '米糠', '稻壳']);
  if (base.endsWith('小麦')) add('制粉', ['面粉', '麸皮']);
  if (base.endsWith('玉米')) add('制粉', ['玉米粉', '玉米糁']);
  if (['谷物', '稻米', '豆类', '油料', '杂粮'].includes(S.profiles[name].family))
    modes['烘干'] = [[name, '干粮']];
  modes['分装'] = [[name, '分装']];
  return modes;
}
actions.processTrial = async (value) => {
  const lot = !Object.hasOwn(S.profiles, value) && value.startsWith('lot:') ? nSt(value.slice(4)) : null;
  const name = lot?.commodity || value || grainCurrent();
  const modes = processOptions(name);
  const quotes = await api('process/quotes');
  const priceChoices = (prod) =>
    opt('', '自行输入售价') +
    quotes
      .filter((x) => x.symbol === S.profiles[prod]?.direct)
      .map((x) =>
        opt(
          x.id,
          `${x.contract} · ${x.day} · ${yuan(x.settle)} 元/吨 · ${x.source}${x.volume === 0 ? ' · 零成交' : ''}`,
        ),
      )
      .join('');
  function row(prod, grade) {
    return `<div class="pLine"><div class="pGroup">${select('产出品类', 'product', outputOpts(prod)) + field('规格 / 等级', 'spec', grade, 'text', 'maxlength="48"') + nQty('预计产出', 'yieldQty') + num('占原料投入', 'yieldShare', '', '%', '.000001', '.000001', 'max="100"') + button('dropProduct', '移除', 'x', 'text')}</div><div class="grid2">${select('价格依据 · 取各来源最近保存日', 'quote', priceChoices(prod)) + field('售价', 'outPrice', '', 'number', 'required min="0" max="10000" step="0.0001"', '元/斤') + field('假设基差', 'basis', '', 'number', 'required min="-1000000" max="1000000" step="0.01" disabled', '元/吨')}</div></div>`;
  }
  let version = 0;
  const init = lot
    ? kv('在库批次', `B${lot.id} · ${esc(lot.grade)} · ${jin(lot.qty)} 斤 · 成本 ${lot.unit} 元/斤`)
    : '';
  const template =
    init +
    `<div class="grid3">${select('工序模板', 'method', nOpts(Object.keys(modes))) + nQty('原料投入', 'qty', lot ? lot.qty / 1000 : '') + (lot ? '' : nPrice('原料成本'))}</div><div class="pCosts">${num('加工费', 'processFee', 0, '元') + num('另付运费', 'freight', 0, '元') + num('其他费用', 'other', 0, '元') + num('目标利润', 'goal', 0, '元')}</div><div class="pTop"><b>产出明细 · 首行为主产品</b>${select('填报方式', 'outputMode', opt('weight', '按重量（斤）') + opt('rate', '按出成比例（%）'))}${button('extraProduct', '增加产出', 'plus', 'small')}</div><div id="pLines"></div><p class="hint">每档出成均以原料投入为基数，合计不得超过 100%。未列作产出的重量计入损耗。选择期货时，售价按（结算价 + 假设基差）÷ 2,000 折算。请核对各合约日期和现货规格。</p><div id="pResult"></div>`;
  const f = formModal(
    '加工测算 · ' + name + '　仅供试算',
    template,
    async (d) => {
      const current = ++version;
      const outputs = $$('.pLine', f).map((r) => {
        const get = (k) => $(`[name=${k}]`, r).value;
        return {
          commodity: get('product'),
          grade: get('spec'),
          ...(d.outputMode === 'rate' ? { share: get('yieldShare') } : { qty: get('yieldQty') }),
          price: get('outPrice'),
          quote: get('quote'),
          basis: get('basis'),
        };
      });
      const payload = {
        ...d,
        commodity: name,
        lot: lot?.id,
        available: lot?.qty,
        cost: lot?.cost,
        outputs,
      };
      const r = await api('process', payload);
      if (!f.isConnected || current !== version) return;
      const outputWeight = (v) => (v / 1000).toLocaleString('zh-CN', { maximumFractionDigits: 11 });
      $('#pResult').innerHTML =
        `<div class="pTop"><b>本次测算</b>${button('processCsv', '导出计算', 'download', 'small')}</div>` +
        table(
          ['产出', '产量（斤）', '占投入', '估计单价 (元/斤)', '预计收入 (元)'],
          r.outputs.map((x) =>
            tr(
              esc(x.name) + ' · ' + esc(x.grade),
              outputWeight(x.qty),
              Number(x.rate) + '%',
              fmt(x.price, 7),
              yuan(x.value),
            ),
          ),
        ) +
        kv('产出率 / 损耗', Number(r.rate) + '% / ' + outputWeight(r.waste) + ' 斤') +
        kv('原料成本 / 追加费用', yuan(r.cost) + ' / ' + yuan(r.fees) + ' 元') +
        kv('预计总收入 / 其中其他产出', yuan(r.revenue) + ' / ' + yuan(r.others) + ' 元') +
        kv('预计加工利润', cash(r.profit) + ' 元') +
        kv('主产品保本价 / 目标价', `${r.floor} / ${r.target} 元/斤`) +
        kv(
          '达到目标时的原料单位成本上限',
          r.ceiling === null ? '原料免费仍无法达到' : r.ceiling + ' 元/斤',
        ) +
        box(
          '按其他产出全部售完的收入抵扣总成本，再除以主产品产量。原料成本上限已扣追加费用和目标利润。仅核算这次加工。',
        );
      actions.processCsv = () => api('process', { ...payload, download: true }, true);
      $('#pResult').scrollIntoView({ block: 'nearest' });
    },
    '计算加工收益',
    true,
  );
  const reset = () => {
    version++;
    $('#pResult').innerHTML = '';
  };
  function amountMode() {
    const percent = f.elements.outputMode.value === 'rate';
    for (const row of $$('.pLine', f)) {
      for (const k of ['yieldQty', 'yieldShare']) {
        const input = $(`[name=${k}]`, row);
        input.disabled = input.closest('label').hidden = (k === 'yieldShare') !== percent;
      }
    }
    reset();
  }
  f.elements.outputMode.onchange = amountMode;
  const wire = () => {
    amountMode();
    $$('.pLine', f).forEach((el) => {
      const quote = $('[name=quote]', el);
      const toggle = () => {
        for (const k of ['basis', 'outPrice']) {
          const x = $(`[name=${k}]`, el);
          x.disabled = x.closest('label').hidden = (k === 'basis') !== !!quote.value;
        }
      };
      quote.onchange = toggle;
      $('[name=product]', el).onchange = (e) => {
        quote.innerHTML = priceChoices(e.target.value);
        $('[name=outPrice]', el).value = $('[name=basis]', el).value = '';
        toggle();
      };
      toggle();
    });
  };
  f.oninput = reset;
  f.elements.method.onchange = () => {
    $('#pLines').innerHTML = modes[f.elements.method.value].map((x) => row(...x)).join('');
    wire();
    reset();
  };
  f.elements.method.onchange();
  actions.extraProduct = () => {
    $('#pLines').insertAdjacentHTML('beforeend', row(name, ''));
    wire();
    reset();
  };
  actions.dropProduct = (_, b) => {
    if ($$('.pLine', f).length === 1) throw Error('至少保留一项产出');
    b.closest('.pLine').remove();
    reset();
  };
};
