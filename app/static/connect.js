'use strict';
let feedState,
  feedTab = 'archive',
  regionName = '花生仁',
  lastConfig,
  chatHistory = [],
  askData = null,
  pendingChat = false;
let quoteFocus, pendingQuotes;
const quoteGroup = (x) =>
  JSON.stringify(
    [Number(x.product), x.name, x.origin, x.spec, x.basis, x.source].map((v) => String(v).trim()),
  );
function focusQuotes(rows) {
  const key = quoteGroup(rows[0]);
  quoteFocus = { key, days: new Set(rows.filter((x) => quoteGroup(x) === key).map((x) => x.day)) };
  feedTab = 'archive';
  if (location.hash.startsWith('#market/')) history.replaceState(null, '', '#market/archive');
}
function drawQuoteStudy(el, rows, onSelect) {
  const cached = Boolean(onSelect);
  if (!rows.length) {
    el.innerHTML = '';
    return;
  }
  const groups = new Map();
  for (const row of rows) {
    const key = quoteGroup(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const keys = [...groups.keys()];
  const selected =
    !cached && groups.has(quoteFocus?.key)
      ? quoteFocus.key
      : keys.find((k) => groups.get(k).length > 1) || keys[0];
  const opts = keys
    .map((key) => {
      const group = groups.get(key),
        r = group[0];
      return opt(key, `${label(r)} · ${r.basis} · ${r.source}（${group.length} 条）`, selected);
    })
    .join('');
  el.innerHTML = `<div class="studySelect"><span>分析对象</span><select aria-label="选择同规格报价">${opts}</select></div><div class="priceStudy"></div>`;
  const selector = $('select', el);
  function draw() {
    const group = groups.get(selector.value);
    const history = [...group].sort((a, b) => a.day.localeCompare(b.day));
    if (onSelect) onSelect(history.at(-1));
    const focusDays = !cached && selector.value === quoteFocus?.key ? quoteFocus.days : null;
    mountPriceStudy($('.priceStudy', el), {
      id: cached ? 'refTrend' : 'quoteTrend',
      title: history[0].name + ' · 批发报价走势',
      history,
      unit: `元/${history[0].basis}公斤`,
      fields: { avg: '均价' },
      extras: [
        ['low', '低价', '#5985c2'],
        ['high', '高价', '#d1882d'],
      ],
      focusDays,
    });
  }
  selector.onchange = () => {
    if (!cached) quoteFocus = { key: selector.value };
    draw();
  };
  draw();
}

const sourceTabs = {
  archive: '报价档案',
  peanut: '花生米',
  region: '分市场报价',
  index: '价格指数',
  deals: '无锡成交',
  log: '采集日志',
};
const feedAddress = (url, label) =>
  `<a href="${esc(url)}" class="link" target="_blank" rel="noopener noreferrer">${esc(label)} ${icon('external-link', 13)}</a>`;
const wbLink = () => feedAddress('https://www.wbncp.com/?a=index&c=Lists&m=home&tid=69', '郑州万邦');
const moaLink = () => feedAddress('https://ncpscxx.moa.gov.cn/', '农业农村部 · 重点农产品市场信息平台');
pages.market = async (id) => {
  if (id && Object.hasOwn(sourceTabs, id)) feedTab = id;
  feedState = await api('feeds');
  content(
    titleBar(
      '市场行情',
      '按需查询官网公开数据，保留发布日和最近一次成功结果。',
      admin()
        ? link('connections', '接口设置', 'settings-2') +
            onlyWrite(
              button('addQuote', '录入报价', 'plus') +
                button('fetchQuotes', '采集报价', 'refresh-cw', 'primary'),
            )
        : onlyWrite(
            button('addQuote', '录入报价', 'plus') +
              button('fetchQuotes', '采集报价', 'refresh-cw', 'primary'),
          ),
    ) + `<div id="feedTabs" class="scrollTabs"></div><div id="feedBody"></div>`,
  );
  drawFeed();
};
actions.feedTab = (id) => {
  feedTab = id;
  if (location.hash !== '#market/' + id) location.hash = 'market/' + id;
  else drawFeed();
};
function drawFeed() {
  const el = $('#feedBody');
  if (!el) return;
  $('#feedTabs').innerHTML = tabs('feedTab', sourceTabs, feedTab);
  if (feedTab === 'archive') {
    el.innerHTML = panel(
      '同规格批发报价',
      `<div class="filters"><select id="feedProduct" aria-label="商品">${opt('', '全部品种') + productOpts('', true)}</select><input aria-label="搜索来源" placeholder="搜索来源、产地或规格" id="feedQ"></div><div id="quoteStudy"></div><div id="feedList"></div><p class="hint">万邦报价按毛重公布，试算时需核对包装比例。报价档案仅展示已确认采集或手工录入的记录。</p>`,
      badge(`${S.quotes.length} 条记录`),
      'data',
    );
    const draw = () => {
      const qs = S.quotes.filter(
        (x) =>
          (!$('#feedProduct').value || +$('#feedProduct').value === x.product) &&
          [x.source, x.origin, x.spec, x.name].join(' ').includes($('#feedQ').value),
      );
      drawQuoteStudy($('#quoteStudy'), qs);
      bindPages(
        qs,
        ['品名', '产地 / 规格', '日期', '低 / 均 / 高 (元/kg)', '口径', '来源', '操作'],
        (q) =>
          tr(
            foodName(product(q.product)),
            esc(q.origin + ' · ' + q.spec),
            q.day + ' ' + badge(freshness(q), 'muted'),
            `${yuan(q.low)} / <b>${yuan(q.avg)}</b> / ${yuan(q.high)}`,
            badge(q.basis, 'blue'),
            feedAddress(q.url, q.source) +
              `<p>${q.source_id === 'external' ? '自定义接口' : q.source_id ? '公开记录 #' + esc(q.source_id.replace('wb:', '')) : '手录 · 待复核'}</p>`,
            product(q.product).active
              ? button('quoteTrial', '试算', 'calculator', 'text', q.id)
              : '已停用',
          ),
        $('#feedList'),
      );
    };
    $('#feedQ').oninput = $('#feedProduct').onchange = draw;
    draw();
    return;
  }
  if (feedTab === 'log') {
    el.innerHTML = panel(
      '最近 50 次采集',
      table(
        ['时间', '渠道', '状态', '记录'],
        feedState.log.map((x) =>
          tr(x.ts, esc(x.channel), badge(x.status, x.status === '失败' ? 'red' : 'green'), esc(x.detail)),
        ),
      ),
    );
    return;
  }
  const area = feedTab === 'region',
    peanut = feedTab === 'peanut',
    deal = feedTab === 'deals',
    key = feedTab + (area ? ':' + regionName : ''),
    cache = feedState.cached[key],
    items = cache?.items || [];
  const cmd = onlyWrite(
    button('fetchReference', peanut ? '更新近 7 天' : '查询官网', 'refresh-cw', 'primary', feedTab),
  );
  const explain = peanut
    ? '近期普通花生米毛重报价，仅作参考。'
    : area
      ? '同名品种的各地批发价，可能存在产地、等级、包装差异。'
      : deal
        ? '无锡朝阳市场电子结算样本按品种和日期汇总。加权价为成交金额之和除以成交总重（公斤），仅覆盖接口返回样本。'
        : '指数反映变动方向，不能作为商品价格。';
  const controls = `<div class="filters">${area ? select('查询品种', 'variety', nOpts(feedState.varieties, regionName), 'id="regionVar"') : ''}${cmd}<span>${cache ? '本地缓存 · ' + cache.ts : '等待首次查询'}</span></div>`;
  el.innerHTML = panel(
    sourceTabs[feedTab],
    controls + `<p class="hint">${explain}</p><div id="feedResults"></div>`,
    peanut ? wbLink() : moaLink(),
    'data',
  );
  if (area)
    $('#regionVar').onchange = (e) => {
      regionName = e.target.value;
      drawFeed();
    };
  const list = $('#feedResults');
  if (!items.length) {
    list.innerHTML = empty(canWrite() ? '点上方查询，成功后可离线查看' : '暂无缓存，请联系业务员查询');
    return;
  }
  if (peanut) {
    const v = items.slice().sort((a, b) => a.day.localeCompare(b.day));
    let last;
    list.innerHTML =
      `<div class="peanutRef"><div id="peanutLatest"></div>${num('每袋含包装总重', 'bag', '', '斤', '.001', '.001') + num('每袋包装扣重', 'tare', '', '斤', '.001')}<div><p>折算均价 · 元 / 净斤</p><h2 id="netRef"></h2>${link('nutProfit', '余货保本 ›', '', 'text')}</div></div><div id="peanutStudy"></div>` +
      table(
        ['日期', '产地', '规格', '低价', '均价', '高价', '来源编号'],
        v
          .slice()
          .reverse()
          .map((x) =>
            tr(
              x.day,
              esc(x.origin),
              esc(x.spec),
              yuan(x.low),
              yuan(x.avg),
              yuan(x.high),
              esc(x.source_id),
            ),
          ),
      );
    const change = () => {
      const w = +$('.peanutRef [name=bag]').value,
        t = +$('.peanutRef [name=tare]').value;
      $('#netRef').textContent =
        !$('.peanutRef [name=tare]').value || !w
          ? '请填写袋重与扣重'
          : w > t && t >= 0
            ? fmt(((last.avg / 200) * w) / (w - t), 4)
            : '请核对袋重';
    };
    $('.peanutRef').oninput = change;
    drawQuoteStudy($('#peanutStudy'), v, (row) => {
      last = row;
      $('#peanutLatest').innerHTML =
        `<p>${last.day}　${esc(last.origin + ' · ' + last.spec)}</p><h2>${yuan(last.avg)} 元 / 毛重公斤</h2><p>每毛重斤 ${fmt(last.avg / 200, 3)} 元</p>`;
      change();
    });
  } else {
    list.innerHTML = `<div class="filters"><input id="refQ" placeholder="筛选名称或省份" aria-label="筛选名称或省份"></div><div id="refTable"></div>`;
    const filter = () =>
      bindPages(
        items.filter((v) => (v.name + (v.province || '')).includes($('#refQ').value)),
        deal
          ? ['成交日期', '品种', '样本笔数', '合计 (kg)', '加权价 (元/kg)', '最后成交']
          : [
              '发布日期',
              area ? '市场' : '指数',
              area ? '省份' : '类型',
              area ? '报价 (元/kg)' : '指数值',
              '上期',
              '变动',
            ],
        (v) =>
          deal
            ? tr(v.day, esc(v.name), v.count, v.volume, v.price, v.last)
            : tr(
                v.day,
                esc(v.name),
                area ? esc(v.province) : badge('指数', 'blue'),
                `<b>${v.price}</b>`,
                v.previous ?? '—',
                v.previous != null ? fmt(v.price - v.previous, area ? 4 : 2) : '—',
              ),
        $('#refTable'),
      );
    $('#refQ').oninput = filter;
    filter();
  }
}
actions.fetchReference = async (channel, b) => {
  makeBusy(b, true);
  try {
    await api('feeds/query', { channel, variety: regionName });
    feedState = await api('feeds');
    drawFeed();
    toast('已获取官网数据');
  } finally {
    makeBusy(b, false);
  }
};
actions.fetchQuotes = async (kind) => {
  const c = admin() ? await api('connections') : {};
  const form = formModal(
    '查询同规格报价',
    select(
      '数据来源',
      'channel',
      opt('wb', '郑州万邦 · 官网公开报价', kind) + (c.feed ? opt('custom', c.feed.name, kind) : ''),
    ) +
      select('万邦分类', 'category', nOpts(feedState.categories)) +
      `<div class="grid2">${dateInput('起始日期', 'start', feedState.start) + dateInput('结束日期', 'end', S.today)}</div>` +
      box(
        '每次查询最多 7 天。仅匹配通用商品档案的同名、同产地、同规格公斤价。查看普通花生米请打开「花生米」标签。',
      ),
    async (d) => {
      const r = await api('feeds/query', d);
      if (!form.isConnected) return;
      const n = r.matches.filter((x) => !x.exists).length;
      pendingQuotes = { code: r.code, rows: r.matches.filter((x) => !x.exists) };
      modal(
        '核对报价 · 暂未写入',
        box(
          `收到 ${r.total} 条，格式通过 ${r.valid} 条，匹配 ${r.matches.length} 条，其中新增 ${n} 条。${r.conflicts} 组价格冲突已排除。`,
        ) +
          (r.matches.length
            ? ''
            : '<p>没有同规格匹配，以下最多展示 5 条校验通过的接口原始报价。可在基础资料补充对应商品。</p>') +
          table(
            ['日期', '商品 / 产地 / 规格', '口径', '低 / 均 / 高 (元/kg)', '状态'],
            (r.matches.length ? r.matches : r.examples).map((x) =>
              tr(
                x.day,
                esc(label(x)),
                esc(x.basis),
                `${yuan(x.low)} / ${yuan(x.avg)} / ${yuan(x.high)}`,
                badge(
                  !r.matches.length ? '未匹配' : x.exists ? '已存在' : '新增',
                  x.exists ? 'muted' : 'green',
                ),
              ),
            ),
          ) +
          `<footer>${button('close', '关闭')}${n ? button('saveFeed', `导入 ${n} 条`, 'save', 'primary', r.code) : ''}</footer>`,
        true,
      );
    },
    '联网预览',
  );
  const toggle = () =>
    (form.elements.category.closest('label').hidden = form.elements.channel.value === 'custom');
  form.elements.channel.onchange = toggle;
  toggle();
};
actions.saveFeed = async (code, b) => {
  makeBusy(b, true);
  try {
    const r = await api('feeds/apply', { code });
    if (pendingQuotes?.code === code && pendingQuotes.rows.length) focusQuotes(pendingQuotes.rows);
    pendingQuotes = null;
    await done(`新增 ${r.inserted} 条，跳过 ${r.duplicate} 条重复，冲突 ${r.conflict} 组`);
  } finally {
    makeBusy(b, false);
  }
};
const secretInput = () =>
  field(
    'API Key',
    'secret',
    '',
    'password',
    'autocomplete="new-password" maxlength="1024" placeholder="请在本机输入密钥"',
  );
const connFooter = (kind, c) =>
  `<div class="formerror" role="alert"></div><div class="actions">${c ? button('disconnect', '清除连接', 'trash-2', '', kind) : ''}<button class="btn primary" type="submit">${icon('save', 16)}保存到本次登录</button></div>`;
pages.connections = async (id) => {
  lastConfig = await api('connections');
  const { model: m, feed: f, presets } = lastConfig;
  content(
    titleBar(
      '接口设置',
      '管理员专用 · 连接随退出登录或服务重启而清除。',
      link('market', '市场行情', 'store') + link('assistant', '经营助手', 'sparkles', 'primary'),
    ) +
      box(
        '密钥仅保存在本次登录的服务端内存中。请只连接你信任的地址，避免在网址、模型名或提问中粘贴密钥。测试模型和对话可能产生服务费用。',
      ) +
      `<div class="grid2 connGrid">${panel(
        '语言模型',
        `<form id="modelForm">${
          select(
            '服务商',
            'provider',
            Object.entries(presets)
              .map(([k, v]) => opt(k, v[0], m?.provider))
              .join(''),
          ) +
          field('接口地址', 'url', m?.url, 'url', 'required placeholder="https://example.com/v1"') +
          field('模型名称', 'model', m?.model, 'text', 'required') +
          secretInput()
        }<p class="hint">自定义服务支持 Chat Completions 格式。选择本机 Ollama 时，请填写已在本机安装的模型名。</p>${connFooter('model', m)}</form>${m ? `<div class="connected">${esc(m.model)} ${button('testModel', '测试已保存连接', 'refresh-cw', 'small')}</div>` : ''}`,
        badge(m ? '本次已配置' : '未配置', m ? 'green' : 'muted'),
      )}
 ${panel(
   '自定义报价源',
   `<form id="feedForm">${field('来源名称', 'name', f?.name, 'text', 'required placeholder="如 县级批发市场"') + field('公网 HTTPS 查询地址', 'url', f?.url, 'url', 'required placeholder="https://example.com/prices"')}
 <div class="grid2">${select('请求方式', 'method', nOpts(['GET', 'POST'], f?.method)) + select('鉴权方式', 'auth', opt('none', '无鉴权', f?.auth) + opt('bearer', 'Bearer Token', f?.auth) + opt('key', 'X-API-Key', f?.auth))}</div>${secretInput() + field('列表路径（根列表留空）', 'path', f?.path ?? 'data.list') + field('按下方顺序填写接口字段名', 'fields', f?.fields || 'day,name,origin,spec,unit,basis,low,avg,high', 'text', 'required')}<p class="hint">依次对应日期、品名、产地、规格、单位、毛净口径、低价、均价、高价。请求传入 start 和 end 两个日期，GET 传查询参数，POST 传 JSON。</p>${connFooter('feed', f)}</form>${f ? `<div class="connected">${esc(f.name)} ${button('testFeed', '预览已保存接口', 'refresh-cw', 'small')}</div>` : ''}`,
   badge(f ? '本次已配置' : '未配置', f ? 'green' : 'muted'),
 )}</div>`,
  );
  $('#main').insertAdjacentHTML('beforeend', futuresSettings(lastConfig.futures));
  const future = $('#futureForm');
  if (id === 'futures') future.closest('.card').scrollIntoView({ block: 'center' });
  const model = $('#modelForm'),
    feed = $('#feedForm');
  const toggle = (form, off) => {
    const e = form.elements.secret;
    e.value = '';
    e.required = !off;
    e.disabled = off;
    e.closest('label').hidden = off;
  };
  function providerChange(initial) {
    const p = model.elements.provider.value;
    model.elements.url.readOnly = p !== 'custom';
    model.elements.url.value = initial && m ? m.url : presets[p][1];
    model.elements.model.value = initial && m ? m.model : presets[p][2];
    toggle(model, p === 'ollama');
  }
  model.elements.provider.onchange = () => providerChange(false);
  providerChange(true);
  feed.elements.auth.onchange = () => toggle(feed, feed.elements.auth.value === 'none');
  feed.elements.auth.onchange();
  future.elements.auth.onchange = () => toggle(future, future.elements.auth.value === 'none');
  future.elements.auth.onchange();
  for (const [kind, form] of [
    ['model', model],
    ['feed', feed],
    ['futures', future],
  ])
    form.onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('[type=submit]', form);
      makeBusy(btn, true);
      try {
        await api('connections/' + kind, formData(form));
        form.elements.secret.value = '';
        if (kind === 'model') chatHistory = [];
        await pages.connections(kind);
        toast('已保存，可测试连接');
      } catch (err) {
        $('.formerror', form).textContent = err.message;
      } finally {
        makeBusy(btn, false);
      }
    };
};
actions.disconnect = async (kind) => {
  await api('connections/' + kind, { clear: true });
  if (kind === 'model') chatHistory = [];
  await pages.connections(kind);
  toast('连接已清除');
};
actions.testFeed = async () => {
  feedState = await api('feeds');
  await actions.fetchQuotes('custom');
};
actions.testModel = async (id, b) => {
  makeBusy(b, true);
  try {
    await api('model/test', {});
    toast('模型已返回有效回答');
  } finally {
    makeBusy(b, false);
  }
};
actions.askTrial = () => {
  ready();
  askData = { ...inputData };
  location.hash = 'assistant/trial';
};
const chatScopes = {
  none: '不附加数据',
  nuts: '粮油利润与余货',
  stock: '通用库存预警',
  report: '近七天通用经营',
  market: '最近批发报价',
  pricing: '当前定价试算',
};
const chatExamples = [
  ['nuts', '粮油余货卖到多少能保本？'],
  ['none', '收购时怎样扣皮？'],
  ['none', '分级成本怎么分摊？'],
  ['stock', '有哪些低库存预警？'],
  ['report', '近七天的利润是多少？'],
];
// 首页、定价页和经营助手共用本次页面会话的对话，模型密钥始终留在服务端。
function drawChat() {
  const el = $('#messages');
  if (!el) return;
  el.innerHTML =
    chatHistory
      .map(
        (x) =>
          `<div class="bubble user">${esc(x.q)}</div><div class="bubble"><b>${icon('sparkles', 15)} ${esc(x.engine)}${x.topic ? ' · ' + esc(x.topic) : ''}</b><div>${esc(x.answer)}</div></div>`,
      )
      .join('') + (pendingChat ? '<p>正在请求回答…</p>' : '');
  if (el.closest('.hpAdvisor')) {
    el.hidden = !chatHistory.length && !pendingChat;
    $('.hpWelcome', el.closest('.hpAdvisor')).hidden = !el.hidden;
  }
  const last = el.lastElementChild;
  if (last && last.offsetHeight > el.clientHeight) {
    el.scrollTop += last.getBoundingClientRect().top - el.getBoundingClientRect().top;
  } else el.scrollTop = el.scrollHeight;
}
async function submitChat(question, payload, topic = '', localAnswer = '') {
  if (pendingChat) return false;
  const conversation = chatHistory;
  pendingChat = true;
  drawChat();
  try {
    const reply = localAnswer ? { answer: localAnswer, engine: '本地规则' } : await api('chat', payload);
    if (chatHistory !== conversation) return false;
    conversation.push({ q: question, topic, ...reply });
    return true;
  } finally {
    pendingChat = false;
    drawChat();
  }
}
pages.assistant = async (id) => {
  const config = admin() ? await api('connections') : {},
    m = config.model;
  content(
    titleBar(
      '经营助手',
      '可查看本机经营摘要，助手无法更改库存或代你记账。',
      button('clearChat', '清空对话', 'trash-2') +
        (admin() ? link('connections', '接口设置', 'settings-2') : ''),
    ) +
      `<div class="chatLayout"><section class="card chatPanel"><div class="assistantIntro"><i>${icon('sparkles', 25)}</i><div><h2>今天想核对哪笔业务？</h2><p>可先选择常见问题，或自己输入。</p></div></div><div class="actions">${chatExamples.map((x, i) => button('prompt', x[1], '', 'small', i)).join('')}</div><div id="messages" aria-live="polite"></div>
 <form id="chatForm"><textarea required maxlength="1500" name="question" rows="3" placeholder="输入问题，Enter 发送，Shift + Enter 换行。请勿输入客户隐私或密钥。">${id === 'trial' ? '请解释本次定价结果与主要风险。' : ''}</textarea><div class="actions">${select('回答方式', 'mode', opt('rules', '本地规则 · 离线') + (m ? opt('model', m.model) : ''))}<button class="btn primary" type="submit">${icon('send', 16)}发送</button></div></form></section>
 ${panel(
   '本次附加的摘要',
   select(
     '摘要范围',
     'scope',
     Object.entries(chatScopes)
       .filter(([k]) => k !== 'pricing' || askData)
       .map(([k, v]) => opt(k, v, id === 'trial' && askData ? 'pricing' : 'none'))
       .join(''),
     'id="scope"',
   ) +
     `<div id="contextGrain" hidden>${select('经营品类', 'contextCommodity', grainOpts(grainChoice, '全部品类'), 'id="contextCommodity"')}</div><div id="contextPreview"></div>` +
     box(
       m
         ? '选模型时，问题、所选摘要和最近四轮模型对话会发往已配置的服务。换主题可先清空对话。'
         : '本地规则按关键词和摘要查询。配置模型后，可在回答方式中切换并连续追问。',
     ) +
     `<p class="hint">回答仅供核对。请以原始单据和公式计算结果为准。</p>`,
   badge('只读', 'blue'),
   'chatSide',
 )}</div>`,
  );
  const form = $('#chatForm'),
    scope = $('#scope'),
    b = $('[type=submit]', form),
    q = form.elements.question;
  drawChat();
  const context = () => ({
    scope: scope.value,
    trial:
      scope.value === 'pricing'
        ? askData
        : scope.value === 'nuts'
          ? { commodity: $('#contextCommodity').value }
          : null,
  });
  let contextSeq = 0;
  $('#contextCommodity').onchange = () => scope.onchange();
  scope.onchange = async () => {
    const seq = ++contextSeq;
    $('#contextGrain').hidden = scope.value !== 'nuts';
    const v = scope.value,
      out = $('#contextPreview');
    out.textContent = '正在读取…';
    try {
      const r = await api('chat', { ...context(), preview: true });
      if (scope.value === v && seq === contextSeq) out.textContent = r.summary;
    } catch (e) {
      out.textContent = e.message;
    }
  };
  await scope.onchange();
  actions.prompt = (i) => {
    scope.value = chatExamples[i][0];
    scope.onchange();
    q.value = chatExamples[i][1];
    q.focus();
  };
  q.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (pendingChat) return;
    const question = q.value.trim();
    if (!question) return;
    makeBusy(b, true);
    try {
      if (
        (await submitChat(question, { ...context(), mode: form.elements.mode.value, question })) &&
        q.value.trim() === question
      )
        q.value = '';
    } catch (err) {
      toast(err.message, true);
    } finally {
      makeBusy(b, false);
    }
  };
};
actions.clearChat = async () => {
  if (pendingChat) throw Error('请等待本轮回答完成');
  await api('chat', { clear: true });
  chatHistory = [];
  drawChat();
  toast('已清空对话');
};
