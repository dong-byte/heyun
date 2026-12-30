'use strict';
function futuresSettings(f) {
  return panel(
    '自定义期货日行情接口',
    `<div class="czAccess"><div>${icon('circle-check', 18)} <b>郑商所日行情</b> ${badge('已内置 · GET')}<p>公开日文件无需密钥，按交易日查询。下方配置仅用于其他数据源。</p></div>${link('czce', '打开日行情', 'arrow-right', 'soft')}</div><form id="futureForm"><div class="grid2">${field('来源名称', 'name', f?.name, 'text', 'required maxlength="50"') + field('公网 HTTPS 地址', 'url', f?.url, 'url', 'required') + select('请求方式', 'method', nOpts(['GET', 'POST'], f?.method)) + select('鉴权方式', 'auth', opt('none', '无鉴权', f?.auth) + opt('bearer', 'Bearer Token', f?.auth) + opt('key', 'X-API-Key', f?.auth)) + secretInput() + field('行情列表路径（根列表留空）', 'path', f?.path ?? '', 'text', 'placeholder="支持 data.list 等嵌套路径"')}</div>${field('依次填写八个字段名', 'fields', f?.fields || 'day,contract,settle,close,prev,volume,interest,unit', 'text', 'required')}<p class="hint">依次为交易日、月份合约、结算价、收盘价、昨结算、成交量、持仓量、单位。日期 YYYY-MM-DD，价格元/吨，数量为手。日期、合约、结算价和单位必须有值。GET 查询参数或 POST JSON 传入 start 和 end，最多 93 天。密钥不会随行情入库。</p>${connFooter('futures', f)}</form>`,
    badge(f ? '本次已配置' : '未配置', f ? 'green' : 'muted') +
      link('futures', '期现分析', 'trending-up', 'small'),
  );
}
const quotePrice = (x) => (x == null ? '—' : yuan(x));
const quoteCount = (x) => (x == null ? '—' : fmt(x, 0));
const unique = (xs) => [...new Set(xs)];
const daysBefore = () => {
  let d = shift(S.today, -1);
  while ([6, 0].includes(dat(d).getUTCDay())) d = shift(d, -1);
  return d;
};
const futureCols = ['交易日', '合约', '结算 (元/吨)', '收盘', '昨结算', '成交 (手)', '持仓 (手)'];
const futureRow = (x) => [
  x.day,
  esc(x.contract),
  quotePrice(x.settle),
  quotePrice(x.close),
  quotePrice(x.prev),
  quoteCount(x.volume),
  quoteCount(x.interest),
];
let marketPick = {};
const futureMetrics = { settle: '结算价', close: '收盘价', volume: '成交量', interest: '持仓量' };
function preferredFuture(records) {
  const symbol = S.profiles[grainCurrent()]?.direct;
  const candidates = records.filter((x) => x.symbol === symbol);
  const list = candidates.length ? candidates : records;
  // 选择最近一日成交最活跃的实际月份，时间序列中不换月。
  return [...list].sort(
    (a, b) =>
      b.day.localeCompare(a.day) ||
      (b.volume ?? -1) - (a.volume ?? -1) ||
      a.contract.localeCompare(b.contract),
  )[0];
}
function followImport(records) {
  const row = preferredFuture(records);
  const symbol = S.profiles[grainCurrent()]?.direct;
  grainChoice = row.symbol === symbol ? grainCurrent() : S.symbols[row.symbol][2].split(' ')[0];
  marketPick = {
    name: grainChoice,
    symbol: row.symbol,
    contract: row.contract,
    source: row.source,
    focusDays: new Set(
      records.filter((x) => x.contract === row.contract && x.source === row.source).map((x) => x.day),
    ),
  };
}

function spotKey(x) {
  return JSON.stringify([x.kind, x.grade, x.source]);
}
function marketFilter(label, name, pairs, value, emptyLabel) {
  return select(
    label,
    name,
    pairs.length ? pairs.map(([v, l]) => opt(v, l, value)).join('') : opt('', emptyLabel),
    pairs.length ? '' : 'disabled',
  );
}
const removeManual = (x, type) =>
  admin() && (type === 'spot' ? x.kind === '核录' : x.source.startsWith('核录 · '))
    ? button('removeQuote', '撤回', '', 'text', type + ':' + x.id)
    : '—';
actions.removeQuote = (id) => {
  let [kind, num] = id.split(':');
  formModal(
    '撤回手工行情',
    field('撤回原因', 'reason', '', 'text', 'required maxlength="100"') +
      box('撤回后不再用于对比，原值和原因会记入审计日志。'),
    async (d) => {
      await api('futures/remove', { ...d, id: num, kind });
      await done('已撤回手工行情');
    },
    '确认撤回',
  );
};
pages.futures = async () => {
  const name = grainCurrent(),
    p = S.profiles[name];
  const data = await api('futures?commodity=' + encodeURIComponent(name));
  if (marketPick.name !== name) marketPick = { name };
  function render() {
    const symbols = Object.keys(S.symbols);
    const available = new Set(data.futures.map((x) => x.symbol));
    const preferred =
      !grainChoice && !available.has(p.direct) && data.futures.length ? data.futures[0].symbol : p.direct;
    const symbol = marketPick.symbol || preferred || data.futures[0]?.symbol || 'PK';
    const direct = symbol === p.direct;
    const rows = data.futures.filter((r) => r.symbol === symbol);
    const active = rows
      .filter((x) => x.day === rows[0].day && x.volume > 0)
      .sort((a, b) => b.volume - a.volume)[0];
    const contracts = unique(rows.map((x) => x.contract));
    const contract = contracts.includes(marketPick.contract)
      ? marketPick.contract
      : active?.contract || contracts[0];
    const sources = unique(rows.filter((x) => x.contract === contract).map((x) => x.source));
    const source = sources.includes(marketPick.source) ? marketPick.source : sources[0];
    const series = rows.filter((r) => r.contract === contract && r.source === source),
      last = series[0];
    const keys = unique(data.spots.map(spotKey));
    const spot = keys.includes(marketPick.spot) ? marketPick.spot : keys[0];
    const spots = data.spots.filter((x) => spotKey(x) === spot);
    const dates = new Map(spots.map((x) => [x.day, x]));
    const matched = direct ? series.filter((r) => dates.has(r.day)) : [];
    const delta = last?.prev ? last.settle - last.prev : null;
    const basis = last && direct && dates.has(last.day) ? dates.get(last.day).price - last.settle : null;
    const monthRows = last
      ? rows
          .filter((x) => x.day === last.day && x.source === source)
          .sort((a, b) => a.contract.localeCompare(b.contract))
      : [];
    const term =
      monthRows.length > 1
        ? panel(
            '同日各月合约对比',
            table(
              ['月份合约', '结算 (元/吨)', '与所选合约价差 (元/吨)', '成交 (手)', '持仓 (手)', ''],
              monthRows.map((x) =>
                tr(
                  esc(x.contract),
                  yuan(x.settle),
                  yuan(x.settle - last.settle),
                  quoteCount(x.volume),
                  quoteCount(x.interest),
                  x.contract === contract
                    ? badge('当前')
                    : button('termSelect', '查看', '', 'text', x.contract),
                ),
              ),
            ) +
              '<p class="hint">以所选合约最近保存日为准。同一来源各月结算价减去所选合约的结算价，未计仓储、资金及转运成本。零成交合约请谨慎对照。</p>',
            badge(last.day, 'muted'),
            'data',
          )
        : '';
    const compared = [...matched].reverse();
    const diffs = compared.map((r) => (dates.get(r.day).price - r.settle) / 100);
    const basisChart =
      compared.length > 1
        ? `<div class="grid2">${panel('同日基差变化', '<div id="basisHistory" class="chart"></div>', badge('元/吨', 'muted')) + panel('可比交易日统计', kv('匹配区间', compared[0].day + ' 至 ' + matched[0].day) + kv('简单平均基差', fmt(sumRows(diffs, (x) => x) / diffs.length) + ' 元/吨') + kv('最低 / 最高基差', fmt(Math.min(...diffs)) + ' / ' + fmt(Math.max(...diffs)) + ' 元/吨') + kv('其中期货零成交', matched.filter((x) => x.volume === 0).length + ' 日') + '<p class="hint">只计算已保存且同日匹配的记录，横轴按可比交易日排列，缺失日不插值。统计包含已发布结算价的零成交日。</p>')}</div>`
        : '';
    const summary = banner([
      [
        '所选合约 · 元/吨',
        quotePrice(last?.settle),
        last ? last.contract + ' · ' + last.day + ' 结算' : '尚无已保存日行情',
      ],
      [
        '较昨结算 · 元/吨',
        quotePrice(delta),
        delta == null ? '待补充昨结算' : fmt((delta / last.prev) * 100) + '%',
      ],
      [
        '同日现货 · 元/吨',
        quotePrice(last ? dates.get(last.day)?.price : null),
        last && dates.has(last.day) ? dates.get(last.day).grade : '需同日同规格报价',
      ],
      ['基差 · 元/吨', quotePrice(basis), direct ? '现货净价 − 期货结算价' : '关联观察，不计算基差'],
    ]);
    const selector = `<section class="card marketSettings"><div id="marketFilters">${
      select('经营品类', 'commodity', grainOpts(name)) +
      marketFilter(
        '参考合约品种',
        'symbol',
        symbols.map((k) => [
          k,
          `${k} · ${S.symbols[k][1]} / ${S.symbols[k][0]}${available.has(k) ? ' · 已保存' : ''}`,
        ]),
        symbol,
      ) +
      marketFilter(
        '合约月份',
        'contract',
        contracts.map((k) => [k, k]),
        contract,
        '暂无合约',
      ) +
      marketFilter(
        '行情来源',
        'source',
        sources.map((k) => [k, k]),
        source,
        '暂无来源',
      ) +
      marketFilter(
        '现货规格与来源',
        'spot',
        keys.map((k) => [k, JSON.parse(k).join(' · ')]),
        spot,
        '暂无净价',
      )
    }</div><div class="marketExplanation">${badge(direct ? '同品类参考' : '关联观察', direct ? 'green' : 'amber')}<span>${direct ? '请核实产地、质量、交货地与税运口径。对应品类不代表本批货物符合交割标准。' : p.direct ? '该品类参考代码为 ' + esc(p.direct) + '，其他品种仅供观察。' : '本品类暂无直接对应合约，可选择相关品种查看走势。'}</span></div></section>`;
    const sourceLink =
      last?.url && last.source === '郑商所每日行情'
        ? `<a href="${esc(last.url)}" target="_blank" rel="noreferrer" class="btn text small">查看原文 ${icon('external-link', 14)}</a>`
        : '';
    const graph = last
      ? '<section id="marketStudy" class="card priceStudy"></section>'
      : panel(
          '行情走势',
          noData(
            '该品种暂时没有日行情',
            S.symbols[symbol][0] === '郑商所'
              ? '按交易日导入，或进入郑商所日行情查询最近发布日。'
              : '可由管理员手工核录或连接有权限的行情接口。',
            admin()
              ? S.symbols[symbol][0] === '郑商所'
                ? link('czce/range', '查询多日行情', 'trending-up', 'primary small')
                : link('connections/futures', '配置接口', 'link', 'small')
              : '',
          ),
        );
    const lastInfo = last
      ? kv('收盘价', quotePrice(last.close) + ' 元/吨') +
        kv('成交 / 持仓量', quoteCount(last.volume) + ' / ' + quoteCount(last.interest) + ' 手') +
        kv('本地保存时间', esc(last.ts))
      : '';
    const matchInfo = !direct
      ? '<p class="hint">相关品种可比较不同月份的结算价。此处不推算跨品类基差和库存利润。</p>'
      : matched.length
        ? kv('可比交易日', matched.length + ' 日') +
          kv('最近匹配日', matched[0].day) +
          kv('该日基差', yuan(dates.get(matched[0].day).price - matched[0].settle) + ' 元/吨')
        : '<p class="hint">同一交易日同时有可比现货与期货结算价时，才展示基差。</p>';
    const gradeRows = data.stock.filter((x) => !spots.length || x.grade === spots[0].grade);
    const scenario =
      direct && last && gradeRows.length
        ? panel(
            '在库成本与基差试算',
            `<div id="hedgeFields" class="grid2">${field('假设基差（有正负）', 'basis', basis == null ? '' : (basis / 100).toFixed(2), 'number', 'step="0.01" min="-1000000" max="1000000" required', '元/吨') + num('后续运费等', 'charge', 0, '元/吨')}</div><div id="basisTable"></div><p class="hint">按当前结存与所选日期结算价测算。保本基差 = 每吨库存成本 + 后续费用 − 结算价。假设售价 = 结算价 + 假设基差。仅核算余货本身，未计历史利润、后续损耗或期货交易，不写入实账。</p>`,
            button('marketSim', '分批试算', 'calculator', 'small'),
          )
        : '';
    content(
      titleBar(
        '期现分析',
        '按合约与来源分析已保存的行情。1 吨 = 2,000 斤。',
        (admin()
          ? link('connections/futures', '接口设置', 'link') + button('futureManual', '核录期货', 'plus')
          : '') +
          onlyWrite(button('spotManual', '登记现货', 'tag')) +
          (data.configured ? button('fetchFutures', '自定义接口', 'download', '', 'custom') : '') +
          (admin()
            ? button('fetchFutures', '单日导入', 'download', '', 'czce') +
              link('czce', '郑商所日行情', 'chart-column', 'primary')
            : ''),
      ) +
        selector +
        graph +
        summary +
        (last?.volume === 0 ? box('该交易日成交量为零，结算价不代表实际成交。', 'warn') : '') +
        (last
          ? panel(
              '行情核对',
              `<div class="grid2"><div>${lastInfo}</div><div>${matchInfo}</div></div>`,
              badge(contract, 'blue') + sourceLink,
            )
          : '') +
        scenario +
        basisChart +
        term +
        panel(
          '合约日行情与同日基差',
          '<div id="futureRows"></div><p class="hint">按选中合约与来源展示已保存的交易日。缺少同日数据时留空，不使用前日价格补齐。</p>',
          badge(series.length + ' 条', 'muted'),
          'data',
        ) +
        panel(
          '现货净价记录',
          '<div id="spotRows"></div><p class="hint">本店成交按同日、同品类、同等级的有效出货原单总额除以净重计算，不含后续退货调整或销售费用。手工采价按填写的地点和规格独立保存。</p>',
          badge(name),
          'data',
        ),
    );
    bindPages(
      series,
      [...futureCols, '同日现货', '基差', '操作'],
      (x) =>
        tr(
          ...futureRow(x),
          quotePrice(dates.get(x.day)?.price),
          quotePrice(direct && dates.has(x.day) ? dates.get(x.day).price - x.settle : null),
          removeManual(x, 'future'),
        ),
      $('#futureRows'),
    );
    bindPages(
      data.spots,
      ['采价日', '规格', '类型', '来源', '净价 (元/吨)', '折算 (元/斤)', '操作'],
      (x) =>
        tr(
          x.day,
          esc(x.grade),
          badge(x.kind, x.kind === '成交' ? 'green' : 'blue'),
          esc(x.source),
          yuan(x.price),
          fmt(x.price / 200000, 4),
          removeManual(x, 'spot'),
        ),
      $('#spotRows'),
    );
    if (last)
      mountPriceStudy($('#marketStudy'), {
        id: 'marketTrend',
        title: `${S.symbols[symbol][1]} · ${contract} 行情分析`,
        monthTitle: `${S.symbols[symbol][1]} · 各月合约对比`,
        history: [...series].reverse(),
        months: monthRows,
        fields: futureMetrics,
        unit: '元/吨',
        focusDays: marketPick.focusDays,
      });
    plotSeries(
      $('#basisHistory'),
      compared.map((x) => x.day),
      [{ title: '基差', color: '#ae7430', values: diffs }],
      '元/吨',
      true,
    );
    actions.termSelect = (id) => {
      marketPick.contract = id;
      delete marketPick.focusDays;
      marketPick.source = source;
      render();
      window.scrollTo(0, 0);
    };
    $('#marketFilters').onchange = (e) => {
      const { name: k, value: v } = e.target;
      if (k === 'commodity') {
        grainChoice = v;
        route();
        return;
      }
      marketPick[k] = v;
      if (k !== 'spot') delete marketPick.focusDays;
      if (k === 'symbol') marketPick.contract = marketPick.source = '';
      if (k === 'contract') marketPick.source = '';
      render();
    };
    actions.marketSim = () => {
      grainChoice = name;
      location.hash = 'nutProfit';
    };
    if (scenario) {
      const el = $('#hedgeFields');
      el.oninput = () => {
        const a = $('[name=basis]', el),
          c = $('[name=charge]', el);
        const ok = a.validity.valid && c.validity.valid;
        const net = last.settle / 100 + Number(a.value);
        $('#basisTable').innerHTML =
          table(
            [
              '等级',
              '结存斤',
              '成本 (元/吨)',
              '保本基差 (元/吨)',
              '假设售价 (元/斤)',
              '余货预计利润 (元)',
            ],
            gradeRows.map((x) => {
              const cost = (x.cost * 20000) / x.qty;
              return tr(
                esc(x.grade),
                jin(x.qty),
                fmt(cost),
                c.validity.valid ? fmt(cost + Number(c.value) - last.settle / 100) : '—',
                ok && net >= 0 ? fmt(net / 2000, 4) : '—',
                ok && net >= 0 ? fmt(((net - c.value - cost) * x.qty) / 2000000) : '—',
              );
            }),
          ) + (ok && net < 0 ? box('假设售价不能为负，请核对基差。', 'warn') : '');
      };
      el.oninput();
    }
    actions.spotManual = () =>
      formModal(
        '登记现货净价 · ' + name,
        `<div class="grid2">${dateInput('实际采价日', 'day', S.today) + field('等级或规格', 'grade', spots[0]?.grade || '', 'text', 'required maxlength="88" list="spotGrades"') + num('现货净重单价', 'price', '', '', '.0001', '.0001') + select('净价单位', 'unit', nOpts(['元/斤', '元/公斤', '元/吨']))}</div><datalist id="spotGrades">${nOpts(unique([...data.stock, ...data.spots].map((x) => x.grade)))}</datalist>` +
          field('采价地点或来源', 'source', '', 'text', 'required maxlength="60"') +
          box('请核实包装扣重，毛重报价需先折算成净价。同来源、同日和同规格仅保存一条。'),
        async (d) => {
          await api('futures/spot', { ...d, commodity: name });
          marketPick.spot = spotKey({ ...d, kind: '核录' });
          await done('已保存现货净价');
        },
      );
  }
  render();
};
actions.futureManual = () =>
  formModal(
    '手工核录期货日行情',
    `<div class="grid2">${
      dateInput('交易日期', 'day', daysBefore()) +
      field(
        '实际月份合约',
        'contract',
        '',
        'text',
        'required maxlength="10" placeholder="品种代码 + 年月"',
      ) +
      num('结算价', 'settle', '', '元/吨', '.01', '.01') +
      [
        ['收盘价', 'close'],
        ['昨结算', 'prev'],
        ['成交量', 'volume'],
        ['持仓量', 'interest'],
      ]
        .map(([k, v], i) =>
          field(
            k + '（选填）',
            v,
            '',
            'number',
            `min="0" step="${i > 1 ? '1' : '.01'}"`,
            i > 1 ? '手' : '元/吨',
          ),
        )
        .join('')
    }</div>` +
      field('核录来源', 'source', '', 'text', 'required maxlength="50"') +
      box('仅支持具体月份合约。支持的品种代码为 ' + Object.keys(S.symbols).join('、') + '。'),
    async (d) => {
      const r = await api('futures/manual', { ...d, unit: '元/吨' });
      marketPick = {
        name: grainCurrent(),
        symbol: d.contract.toUpperCase().match(/[A-Z]+/)[0],
        contract: r.contract,
        source: '核录 · ' + d.source.trim(),
      };
      await done(r.inserted ? '已保存期货行情' : '该条行情已保存，无需重复添加');
    },
  );
actions.fetchFutures = (channel) =>
  formModal(
    channel === 'czce' ? '郑州商品交易所 · 日行情' : '从期货接口获取行情',
    channel === 'czce'
      ? dateInput('已发布的交易日', 'day', daysBefore()) +
          box('读取官方日行情文件中的可识别粮油品种，含全部月份合约。节假日或尚未发布时请改选交易日。')
      : `<div class="grid2">${dateInput('开始日期', 'start', shift(S.today, -6)) + dateInput('结束日期', 'end', S.today)}</div>`,
    async (d) => {
      const r = await api('futures/preview', { channel, ...d });
      const first = r.records[0];
      formModal(
        '核对期货行情',
        box(
          `${esc(first.source)} · 共 ${r.total} 条，${unique(r.records.map((x) => x.symbol))
            .map(esc)
            .join('、')}。单位为元/吨，重复值将跳过，遇到同来源价格冲突整批取消。`,
        ) + `<div id="futurePreview"></div>`,
        async () => {
          const x = await api('futures/apply', { code: r.code });
          followImport(r.records);
          await done(`已保存 ${x.inserted} 条，跳过重复 ${x.duplicate} 条`);
        },
        '确认保存全部',
        true,
      );
      bindPages(r.records, futureCols, (x) => tr(...futureRow(x)), $('#futurePreview'));
    },
    '查询并预览',
  );
