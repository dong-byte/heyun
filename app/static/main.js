'use strict';
const logo = `<div class="brand"><img src="/static/logo.svg" width="40" height="40" alt=""><div>禾衡<small>农产品购销管理</small></div></div>`;
const nav = [
  [
    '工作台',
    [
      ['home', '经营概览', 'layout-dashboard'],
      ['board', '数据看板', 'chart-column'],
      ['ledger', '通用购销', 'notebook-pen'],
      ['stock', '通用库存', 'boxes'],
      ['reports', '经营报表', 'chart-no-axes-combined'],
    ],
  ],
  [
    '粮油业务',
    [
      ['academy', '科普中心', 'book-open'],
      ['varieties', '品类库', 'wheat'],
      ['nuts', '粮油收购', 'scale'],
      ['peanutStock', '分级与库存', 'boxes'],
      ['nutProfit', '余货保本', 'chart-line'],
      ['customers', '客户档案', 'users-round'],
    ],
  ],
  [
    '定价与行情',
    [
      ['chain', '产业链定价', 'wheat'],
      ['pricing', '保本定价', 'calculator'],
      ['cases', '方案对比', 'flask-conical'],
      ['czce', '郑商所日行情', 'chart-column'],
      ['futures', '期现分析', 'trending-up'],
      ['market', '市场行情', 'store'],
      ['plans', '历史方案', 'history'],
      ['assistant', '经营助手', 'sparkles'],
    ],
  ],
  [
    '基础管理',
    [
      ['master', '基础资料', 'clipboard-list'],
      ['connections', '接口设置', 'link'],
      ['system', '系统管理', 'settings'],
    ],
  ],
];
function login() {
  const first = S.setup;
  const prompt = first ? '创建管理员' : '登录禾衡';
  document.title = prompt + ' · 禾衡';
  const inputs = first
    ? field(
        '管理员称呼',
        'display',
        '',
        'text',
        'required maxlength="20" autocomplete="name" placeholder="输入姓名或常用称呼"',
      ) +
      field(
        '设置密码',
        'password',
        '',
        'password',
        'required minlength="12" maxlength="100" autocomplete="new-password" placeholder="请设置 12 至 100 位密码"',
      ) +
      field(
        '确认密码',
        'confirm',
        '',
        'password',
        'required minlength="12" maxlength="100" autocomplete="new-password" placeholder="再次输入密码"',
      )
    : field(
        '账号或注册称呼',
        'username',
        '',
        'text',
        'autocomplete="username" required maxlength="32" placeholder="admin 或注册称呼"',
      ) +
      field(
        '密码',
        'password',
        '',
        'password',
        'autocomplete="current-password" required placeholder="请输入密码"',
      );
  $('#app').innerHTML =
    `<main class="login"><div class="signArt">${logo}<div><p class="overline">农产品购销台账与保本定价分析系统</p><h1>每一笔购销，<br>都是定价的依据。</h1><p>从过磅收购到分级出货，逐批核算库存和利润。</p></div><img src="/static/farm.svg" alt="田野与谷仓插画"></div><div class="signIn"><form id="loginForm">${logo}<div class="bookStatus">${icon('lock-keyhole', 15)} 正式账套 · ${S.remote ? '服务器存储' : '本机存储'}</div><h1>${prompt}</h1><p>${first ? '首次使用，管理员账号为 <b>admin</b>。请妥善保管密码。' : '首位管理员账号是 <b>admin</b>。也可以输入注册时的唯一称呼。'}</p>${inputs}<div class="formerror" role="alert"></div><button type="submit" class="btn primary full">${first ? '创建并进入账套' : '登 录'} ${icon('arrow-right')}</button><div class="loginNote">${first ? '账套从空白开始，后续可在系统管理中添加业务员和只读账号。' : S.remote ? '请在离开设备前退出登录，妥善保管数据备份。' : '忘记管理员密码时，可在安装目录运行「本机找回管理员密码.cmd」。'}</div></form></div></main>`;
  const f = $('#loginForm');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = $('[type=submit]', f);
    makeBusy(b, true);
    try {
      const data = formData(f);
      if (first && data.password !== data.confirm) throw Error('两次密码输入不一致');
      const current = await api('me');
      S.csrf = current.csrf;
      if (first !== current.setup) return start();
      await api(first ? 'setup' : 'login', data);
      await start();
    } catch (err) {
      $('.formerror', f).textContent = err.message;
    } finally {
      makeBusy(b, false);
    }
  };
}
function frame(page) {
  const alerts = warnList().length;
  const item = nav.flatMap((g) => g[1]).find((n) => n[0] === page);
  document.title = item[1] + ' · 禾衡';
  $('#app').innerHTML =
    `<div id="shell"><div class="shade" data-act="menu"></div><aside><a href="#home">${logo}</a><nav>${nav
      .map(
        ([group, links]) =>
          `<p>${group}</p>${links
            .filter(
              ([id]) =>
                (!['system', 'connections', 'czce'].includes(id) && (id !== 'customers' || canWrite())) ||
                admin(),
            )
            .map(
              ([id, title, ic]) =>
                `<a href="#${id}" class="${id === page ? 'selected' : ''}">${icon(ic, 19)}${title}${id === 'stock' && alerts ? `<em>${alerts}</em>` : ''}</a>`,
            )
            .join('')}`,
      )
      .join(
        '',
      )}</nav><div class="sidefoot"><div class="local"><span>${icon('warehouse', 18)}正式账套</span><small><i></i>${S.remote ? '服务器存储' : '本机存储'}</small></div></div></aside>
 <div class="workspace"><header><div class="row"><button class="iconbtn" data-act="menu" aria-label="切换导航">${icon('panel-left', 19)}</button><span class="vline"></span><span class="bread">${nav.find((n) => n[1].includes(item))[0]} ${icon('chevron-right', 15)}</span><b>${item[1]}</b></div>
 <div class="row"><button class="iconbtn" data-act="help" aria-label="使用帮助" title="使用帮助">${icon('circle-help', 20)}</button><a href="#stock" class="iconbtn" title="库存预警" aria-label="库存预警">${icon('bell', 20)}${alerts ? '<i></i>' : ''}</a><span class="vline"></span><details class="profile"><summary><span class="avatar">${icon('user-round', 19)}</span><div>${esc(S.user.display)}<small>${roleNames[S.user.role]}</small></div>${icon('chevron-down', 15)}</summary><section>${button('password', '修改密码', 'lock-keyhole', 'text')}${button('logout', '退出登录', 'log-out', 'text')}</section></details></div></header>
 <main id="main"></main></div></div>`;
  $('nav .selected')?.scrollIntoView({ block: 'nearest' });
  if (localStorage.navMini === '1' && innerWidth > 900) $('#shell').classList.add('mini');
}
let routeSeq = 0,
  pricingDesk;
async function loadPricingDesk() {
  if (!document.querySelector('link[data-pricing-style]')) {
    const sheet = document.createElement('link');
    sheet.rel = 'stylesheet';
    sheet.href = '/static/desk.css';
    sheet.dataset.pricingStyle = '';
    document.head.append(sheet);
  }
  pricingDesk = await import('./desk.js');
}
async function route() {
  if (!S.user) return;
  calcVersion++;
  clearTimeout(calcTimer);
  closeModal();
  let [page, id, qid] = location.hash.slice(1).split('/');
  if (
    !Object.hasOwn(pages, page) ||
    (['system', 'connections', 'czce'].includes(page) && !admin()) ||
    (page === 'customers' && !canWrite())
  )
    page = 'home';
  if (stopScreen) {
    stopScreen();
    stopScreen = null;
  }
  if (page === 'screen') {
    document.title = '粮油数据大屏 · 禾衡';
    $('#app').innerHTML = '<main id="hhScreen"><div class="hhLoading">正在读取粮油数据…</div></main>';
  } else {
    if ($('#hhScreen') && document.fullscreenElement === document.documentElement)
      document.exitFullscreen().catch(() => {});
    frame(page);
  }
  window.scrollTo(0, 0);
  const seq = ++routeSeq,
    oldHash = location.hash;
  try {
    if (page === 'home' || S.today !== new Date(Date.now() + 28800000).toISOString().slice(0, 10))
      await refresh();
    if (seq !== routeSeq) return;
    if (['home', 'pricing', 'chain'].includes(page) && !pricingDesk) await loadPricingDesk();
    if (seq !== routeSeq) return;
    await pages[page](id, qid);
    if (seq !== routeSeq && S.user && location.hash !== oldHash) {
      clearTimeout(S.pending);
      S.pending = setTimeout(route, 20);
    }
  } catch (e) {
    if (page === 'screen' && $('#hhScreen'))
      $('#hhScreen').innerHTML =
        `<div class="hhLoading">${esc(e.message)} ${link('board', '返回看板', 'arrow-left')}</div>`;
    else if ($('#main')) content(box(esc(e.message), 'warn'));
    console.error(e);
  }
}
async function start() {
  Object.assign(S, await api('me'));
  if (!S.user) return login();
  await refresh();
  await route();
}
Object.assign(actions, {
  async logout() {
    await api('logout', {});
    location.replace('/');
  },
  password() {
    formModal(
      '修改密码',
      field('当前密码', 'old', '', 'password', 'required autocomplete="current-password"') +
        field(
          '新密码（12 至 100 位）',
          'password',
          '',
          'password',
          'required minlength="12" maxlength="100" autocomplete="new-password"',
        ),
      async (d) => {
        await api('password', d);
        closeModal();
        toast('密码已更新');
      },
    );
  },
  menu() {
    const el = $('#shell');
    if (innerWidth <= 900) el.classList.toggle('open');
    else {
      el.classList.toggle('mini');
      localStorage.navMini = el.classList.contains('mini') ? '1' : '0';
      setTimeout(redraw, 240);
    }
  },
  help() {
    modal(
      '使用帮助',
      `<div class="help"><h3>1　粮油收购</h3><p>在品类库查看适用的质检和分级项目。点击「粮油收购」中的「收购入库」，可随单新建卖家并填写加工地点。整件进货按件数与净质量计算。过磅时核对重车、车皮、包数和每包扣重后确认入账。车重可以选公斤，每包扣重和结算用斤。</p><h3>2　分级、销售与费用</h3><p>分级时分别记录各等级产出和筛选损耗。分批出货后在原单办理退货。在经营费用登记电费、工资等，已计入批次的费用不要重复录入。</p><h3>3　定价与行情</h3><p>粮油商品可在「余货保本」中按品类核算。在「期现分析」比对同日净价与期货结算价。通用购销单独按公斤记账。查询市场报价时请核对日期、产地和计重口径。保存后的定价方案可对比，不计入利润。</p></div>${box('请定期在系统管理下载备份，另存到受保护的其他设备。')}`,
    );
  },
});
function redraw() {
  drawTrend();
  drawAnalysis();
}
let rt;
window.addEventListener('resize', () => {
  clearTimeout(rt);
  rt = setTimeout(redraw, 100);
});
window.addEventListener('hashchange', route);
window.addEventListener('unhandledrejection', (e) => toast(e.reason?.message || '请求失败', true));
start().catch((e) => {
  $('#app').innerHTML =
    `<div class="loading">${esc(e.message)}　<a class="link" href="/">重新加载</a></div>`;
});
