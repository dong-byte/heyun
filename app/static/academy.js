'use strict';
// 图鉴只读取本地资料。商品标签始终保留实际经营名称，原料与加工品各取自己的交收口径。
const aPhoto = (p, lazy = false) =>
  `<img src="/static/crops/${esc(p.file)}" alt="${esc(p.caption)}" ${lazy ? 'loading="lazy"' : ''} decoding="async">`;
const aCover = (g) => g.photos.find((p) => p.cover);
const aNo = (n) => String(n).padStart(2, '0');
const aRoute = (name, crop) => `academy/${encodeURIComponent(name)}/${encodeURIComponent(crop)}`;
const aChip = (name, crop, active = false, label = name) =>
  `<a class="aChip ${active ? 'current' : ''}" href="#${aRoute(name, crop)}" ${active ? 'aria-current="page"' : ''}>${esc(label)}</a>`;
const aFooter = (crop, note) =>
  `<footer class="aFooter"><p>${esc(note)}</p><button type="button" class="link" data-act="aPhotoInfo" data-id="${esc(crop)}">${icon('info', 14)} 图片说明</button></footer>`;
// 农技出处保留在随附资料里，阅读界面只呈现周期和适用条件。
const aPeriod = (text) =>
  text
    .replace(/^FAO /, '')
    .replace('普渡大学手册给出约 90–120 天无霜条件的参考', '无霜期可参考 90–120 天')
    .replace('普渡大学手册参考约', '约');
// 打开说明时按作物列出对应作品，普通图鉴与放大窗口无需渲染外部链接。
actions.aPhotoInfo = (crop) => {
  const { guides } = aCatalog;
  const options = guides.map((g) => opt(g.crop, `${g.crop} · ${g.photos.length} 张`, crop)).join('');
  modal(
    '图片说明',
    `<div class="aPhotoInfo"><label><span>选择作物</span><select id="aInfoCrop">${options}</select></label>
    <p class="hint">图片来自 Wikimedia Commons，已按比例缩放并转为 WebP。封面和缩略图可能局部取景。各图沿用所列许可，可点击文件名查看原始作品。</p>
    <div id="aInfoRows"></div></div>`,
    true,
  );
  const selectCrop = $('#aInfoCrop', dialog);
  const render = () => {
    const g = guides.find((x) => x.crop === selectCrop.value);
    $('#aInfoRows', dialog).innerHTML = g.photos
      .map(
        (
          p,
        ) => `<div class="aCreditRow">${aPhoto(p)}<div><b>${esc(g.steps[p.stage - 1].name)} · ${esc(p.caption)}</b>
      <div class="aAttribution"><span>${esc(p.artist)}</span>${sourceLink(p.url, p.title)}${p.rights ? sourceLink(p.rights, p.license) : '<span>公有领域</span>'}</div></div></div>`,
      )
      .join('');
  };
  selectCrop.onchange = render;
  render();
};
let aCatalog = null,
  aFilter = '',
  aTerm = '';
function aIndex({ guides, products }) {
  const banner = guides.find((g) => g.crop === '油菜'),
    hero = aCover(banner);
  const count = guides.reduce((t, g) => t + g.photos.length, 0);
  const names = grainProfiles().filter((x) => hasChain(x.name));
  const groups = families.filter((f) => names.some((p) => p.family === f));
  content(`<div class="aPage">
 <div class="aHero">${aPhoto(hero)}<div class="aHeroCopy"><div class="aEyebrow">${icon('book-open')} 禾衡科普中心</div><h1>作物生长图鉴</h1><p>看懂田间变化，学会采收、分级和计价。</p><div class="aCounts"><span><b>${guides.length}</b> 条作物路线</span><span><b>${Object.keys(products).length}</b> 种商品</span><span><b>${count}</b> 张实拍</span></div></div>
 <a class="aFeature" href="#${aRoute('油菜籽', banner.crop)}">油菜花期 ${icon('arrow-right', 16)}</a></div>
 <section class="aCatalog"><div class="aTools"><div><h2>浏览图鉴</h2><span id="aCount" aria-live="polite"></span></div><label class="aSearch">${icon('search', 18)}<input type="search" aria-label="搜索图鉴" id="aSearch" placeholder="搜索商品、作物或阶段，如下针" value="${esc(aTerm)}"></label></div>
 <div class="aGroups">${['', ...groups].map((f) => `<button type="button" data-act="aGroup" data-id="${esc(f)}">${esc(f || '全部')}</button>`).join('')}</div>
 <div id="aCards"></div></section>
 ${aFooter(banner.crop, '各地品种、季节和栽培条件不同，生长阶段请结合当地农技指导和田间实测判断。')}</div>`);
  function render() {
    const term = aTerm.trim().toLowerCase();
    $$('.aGroups button').forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.id === aFilter)),
    );
    const rows = guides.flatMap((g) => {
      const match = [g.crop, g.question, ...g.steps.map((s) => s.name)]
        .join(' ')
        .toLowerCase()
        .includes(term);
      const tags = names.filter(
        (p) =>
          (!aFilter || p.family === aFilter) &&
          g.products.includes(p.template || p.name) &&
          (match || p.name.toLowerCase().includes(term)),
      );
      if (!tags.length) return [];
      const first = tags.find((p) => p.name === g.products[0]) || tags[0];
      return [
        `<article class="aCard"><a href="#${aRoute(first.name, g.crop)}"><div class="aPreview">${aPhoto(aCover(g), true)}<span>${g.photos.length} 张实拍</span></div><div class="aCardText"><div><h3>${esc(g.crop)}</h3><small>${g.steps.length} 个阶段</small>${icon('arrow-right', 17)}</div><p>${esc(g.question)}</p></div></a><div class="aTags">${tags.map((p) => aChip(p.name, g.crop)).join('')}</div></article>`,
      ];
    });
    $('#aCount').textContent = `${rows.length} 条路线`;
    $('#aCards').innerHTML =
      rows.join('') ||
      `<div class="aEmpty">${icon('search', 27)}<h3>未找到对应图鉴</h3><p>试试其他商品名、阶段或类别</p>${button('aReset', '清除筛选', 'rotate-ccw', 'soft')}</div>`;
  }
  actions.aGroup = (f) => {
    aFilter = f || '';
    render();
  };
  actions.aReset = () => {
    aTerm = aFilter = $('#aSearch').value = '';
    render();
  };
  $('#aSearch').oninput = (e) => {
    aTerm = e.target.value;
    render();
  };
  render();
}
function aArticle({ products, guides }, name, chosen) {
  const p = S.profiles[name],
    base = p.template || name,
    product = products[base];
  const crop = product.routes.includes(chosen) ? chosen : product.routes[0],
    g = guides.find((x) => x.crop === crop);
  const path = 'chain/' + encodeURIComponent(name),
    suffix = product.routes.length > 1 ? '-' + encodeURIComponent(crop) : '',
    farmLink = path + '/farm' + suffix,
    priceLink = suffix ? path + '/price' + suffix : path,
    photos = g.photos;
  const chips =
    product.routes.length > 1
      ? product.routes.map((c) => aChip(name, c, c === crop, c + '制糖')).join('')
      : [...new Set([...g.products, name])].map((n) => aChip(n, crop, n === name)).join('');
  const steps = g.steps
    .map((s, i) => {
      const pi = photos.findIndex((x) => x.stage === i + 1);
      return `<li id="aStep${i + 1}"><span class="aNumber">${aNo(i + 1)}</span><div><div class="aStepName"><h3>${esc(s.name)}</h3>${pi < 0 ? '' : `<button type="button" data-act="aSee" data-id="${pi}">${aPhoto(photos[pi], true)} 看图</button>`}</div><p>${esc(s.cue)}</p><p class="aRecord"><b>现场记录</b>${esc(s.record)}</p></div></li>`;
    })
    .join('');
  const final = [
    ['采后处理', product.process],
    ['成本核对', product.inputs],
    ['分级依据', p.grades.join('、')],
    ['实测指标', p.checks.join('、')],
    ['用途与渠道', p.use.join('、')],
  ];
  content(`<div class="aPage aRead"><div class="aToolbar">${link('academy', '全部图鉴', 'arrow-left', 'text')}<div class="actions">${link(farmLink, '生产档案', 'notebook-pen')}${link(priceLink, '产业链定价', 'calculator', 'primary')}</div></div>
 <div class="aHeading"><div class="aEyebrow">${icon('sprout')} ${esc(p.family)}　/　${esc(name)} ${p.template ? ' · 参照' + esc(base) : ''}</div><h1>${esc(crop)}<span>生长图鉴</span></h1><p>${esc(g.question)}</p><div class="aTags"><small>${product.routes.length > 1 ? '原料路线' : '关联商品'}</small>${chips}</div></div>
 <div class="aSpread"><div class="aVisual"><div class="aSticky"><div class="aGallery card"><div id="aImage"></div><div class="aStrip">${photos.map((x, i) => `<button type="button" data-act="aPic" data-id="${i}" aria-label="查看${esc(x.caption)}">${aPhoto(x)}</button>`).join('')}</div><div id="aCaption" aria-live="polite"></div></div>
 <div class="aSeason"><b>${icon('calendar-days', 17)} 周期怎么判断</b><p>${esc(aPeriod(g.period))}</p><small>先认田间特征，再结合本地品种和天气。参考期不自动推算采收日或价格。</small></div></div></div>
 <div class="aText"><section class="card aTimeline"><div class="aSection"><h2>生长与采收</h2><small>${g.steps.length} 个阶段 · ${photos.length} 张实拍</small></div><ol>${steps}</ol></section>
 <section class="card aPrice"><div class="aEyebrow">${icon('scale')} 从田间到交收</div><h2>${esc(name)}怎么验收和计价</h2>${final.map(([k, v]) => `<div class="aLine"><b>${k}</b><span>${esc(v)}</span></div>`).join('')}<p class="hint">用实测净产量、实际费用与合同约定试算。已分级出售的次品和已折重的水分不要重复扣减。</p><div class="actions">${link(priceLink, '试算' + esc(name) + '保本价', 'calculator', 'primary')}${link(farmLink, '查看种植与加工', 'leaf')}</div></section></div></div>
 ${aFooter(crop, '生长阶段可能重叠，照片展示不同地点和批次的典型特征。交收以实际检测和合同约定为准。')}</div>`);
  let current = 0;
  function photo(i) {
    current = (Number(i) + photos.length) % photos.length;
    const x = photos[current];
    $('#aImage').innerHTML =
      `<button type="button" class="aZoom" data-act="aLarge" aria-label="放大实拍图">${aPhoto(x)}</button><span>${aNo(current + 1)} / ${aNo(photos.length)}</span><button type="button" data-act="aPrev" aria-label="上一张">${icon('chevron-left')}</button><button type="button" data-act="aNext" aria-label="下一张">${icon('chevron-right')}</button>`;
    $('#aCaption').innerHTML =
      `<b>${aNo(x.stage)}　${esc(g.steps[x.stage - 1].name)}</b><p>${esc(x.caption)}</p>`;
    $$('.aStrip button').forEach((b, j) => b.setAttribute('aria-pressed', String(j === current)));
    $$('.aTimeline li').forEach((li, j) => li.classList.toggle('showing', j + 1 === x.stage));
  }
  actions.aPic = photo;
  actions.aPrev = () => photo(current - 1);
  actions.aNext = () => photo(current + 1);
  actions.aLarge = () => {
    const x = photos[current];
    modal(x.caption, `<div class="aEnlarged">${aPhoto(x)}</div>`, true);
  };
  actions.aSee = (i) => {
    photo(i);
    if (matchMedia('(max-width: 1080px)').matches || $('.aGallery').getBoundingClientRect().bottom < 100)
      actions.aLarge();
  };
  photo(0);
}
pages.academy = async (encoded, rawCrop) => {
  const data = (aCatalog ||= await api('academy'));
  let name = '',
    crop = '';
  try {
    name = decodeURIComponent(encoded || '');
    crop = decodeURIComponent(rawCrop || '');
  } catch {
    name = '';
  }
  if (hasChain(name) && Object.hasOwn(data.products, S.profiles[name].template || name))
    aArticle(data, name, crop);
  else aIndex(data);
};
