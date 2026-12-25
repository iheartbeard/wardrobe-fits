/**
 * HTML-шаблоны страницы. Весь динамический текст проходит через esc(),
 * поэтому названия вещей с «&» или «<» не ломают разметку.
 */

const ESCAPES = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'};

export const esc = (value) => String(value).replace(/[&<>"']/g, (ch) => ESCAPES[ch]);

/** Цветной кружок. Цвет передаётся через CSS-переменную, у вещей без цвета рисуется штриховка. */
/** Доля основного цвета в плашке, %; детали делят остаток поровну. */
/** Доля основного цвета: 60% при двух цветах, 52% при трёх и более (остальное делится поровну). */
export const mainColorShare = (count) => (count === 2 ? 60 : 52);

/**
 * Доли цветов плашки, %: цвета с заданной долей (мелкий акцент, например пуллеры молнии) получают её,
 * остальное делится по обычному правилу: основной 60% при двух цветах, 52% при трёх и больше, детали поровну.
 * @param {(number|null)[]} fixed Заданные доли или null
 */
function colorShares(fixed) {
  const free = fixed.map((share, i) => (share == null ? i : -1)).filter((i) => i >= 0);
  const rest = 100 - fixed.reduce((sum, share) => sum + (share || 0), 0);
  const main = free.length === 1 ? rest : (rest * mainColorShare(free.length)) / 100;
  const detail = free.length > 1 ? (rest - main) / (free.length - 1) : 0;
  return fixed.map((share, i) => (share != null ? share : i === free[0] ? main : detail));
}

/**
 * Фон плашки цвета: один цвет или основной сверху и детали снизу.
 * @param {{hex: string|null, colors?: string[], colorShares?: (number|null)[]}} item
 */
export function swatchBackground(item) {
  const colors = item.colors && item.colors.length ? item.colors : item.hex ? [item.hex] : [];
  if (colors.length < 2) {
    return colors[0] || null;
  }
  const shares = colorShares(item.colorShares || colors.map(() => null));
  let edge = 0;
  const stops = colors.map((hex, i) => {
    const from = edge;
    edge = i === colors.length - 1 ? 100 : edge + shares[i];
    return `${hex} ${+from.toFixed(2)}% ${+edge.toFixed(2)}%`;
  });
  return `linear-gradient(180deg, ${stops.join(', ')})`;
}

const swatchAttr = (item) => {
  const background = swatchBackground(item);
  return background ? ` style="--swatch:${esc(background)}"` : '';
};

export const dotMarkup = (item) => `<span class="dot${item.hex ? '' : ' nc'}"${swatchAttr(item)}></span>`;

export const chipMarkup = (item) =>
  `<button type="button" class="chip" data-goto="${esc(item.id)}" title="Показать в списке"><i class="cd${item.hex ? '' : ' nc'}"${swatchAttr(item)}></i>${esc(item.name)}</button>`;

export function cardMarkup(item) {
  return (
    `<button type="button" class="card${item.isNone ? ' none' : ''}" data-slot="${item.slot}" data-id="${esc(item.id)}" aria-pressed="false">` +
    `${dotMarkup(item)}<span class="nm">${esc(item.name)}</span>` +
    `<span class="meta"><span>${esc(item.colorName)}</span></span></button>`
  );
}

/** Карточки, сгруппированные по полю group в порядке первого появления. */
export function groupsMarkup(items) {
  const groups = new Map();
  items.forEach((item) => {
    const key = item.group || '';
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key).push(item);
  });
  return [...groups]
    .map(
      ([title, list]) =>
        `<div class="grp">${title ? `<h3>${esc(title)}</h3>` : ''}<div class="cards">${list.map(cardMarkup).join('')}</div></div>`,
    )
    .join('');
}

const cardsGroup = (items, title = '') =>
  `<div class="grp">${title ? `<h3>${esc(title)}</h3>` : ''}<div class="cards">${items.map(cardMarkup).join('')}</div></div>`;

export function sectionsMarkup(model) {
  const tees = model.layers.filter((layer) => layer.kind === 'tee');
  /* Верхние вещи, которые показываются среди слоёв (овершот поверх свитера), а не в куртках */
  const jackets = model.outer.filter((item) => !item.showWithLayers);
  const others = [
    ...model.layers.filter((layer) => layer.kind !== 'tee'),
    ...model.outer.filter((item) => item.showWithLayers),
  ];
  return [
    `<section class="sec"><h2>Верхняя одежда</h2>${cardsGroup([model.noJacket])}${groupsMarkup(jackets)}</section>`,
    model.insulation.length
      ? `<section class="sec"><h2>Утепление под куртку</h2><p class="hint hint--tight">Лайнер или пуховый жилет между курткой и средним слоем. Не обязательно; худи с ним не сочетается.</p>${groupsMarkup(model.insulation)}</section>`
      : '',
    `<section class="sec"><h2>Средний слой</h2><p class="hint hint--tight">Футболка и слой поверх неё выбираются отдельно, в каждой группе можно выбрать одну вещь.</p>${groupsMarkup(tees)}${groupsMarkup(others)}</section>`,
    `<section class="sec"><h2>Низ</h2>${cardsGroup(model.bottoms)}</section>`,
    `<section class="sec"><h2>Обувь</h2>${groupsMarkup(model.shoes)}</section>`,
    `<section class="sec"><h2>Аксессуары</h2>${groupsMarkup(model.headwear)}${cardsGroup([model.noScarf, ...model.scarves], `Шарфы (${model.season.scarfRange})`)}${model.bags.length ? cardsGroup([model.noBag, ...model.bags], 'Сумки через плечо') : ''}</section>`,
  ].join('');
}

export const seasonButtonsMarkup = (seasons, current) =>
  Object.entries(seasons)
    .map(
      ([key, season]) =>
        `<button type="button" data-season="${key}" aria-pressed="${key === current}">${esc(season.label)}</button>`,
    )
    .join('');

export const bandButtonsMarkup = (bands, currentKey) =>
  bands
    .map(
      (band) =>
        `<button type="button" data-band="${esc(band.key)}" aria-pressed="${band.key === currentKey}">${esc(band.label)}</button>`,
    )
    .join('');

export const weatherButtonsMarkup = (filters, current) =>
  filters
    .map(
      (filter) =>
        `<button type="button"${filter.key === 'rain' ? ' class="rainb"' : ''} data-wx="${filter.key}" aria-pressed="${filter.key === current}">${esc(filter.label)}</button>`,
    )
    .join('');

function lookBody(items, scale, mask, weatherPills, note) {
  const visible = items.filter((item) => item && !item.isNone);
  const dots = visible.map((item) => `<i class="${item.hex ? '' : 'nc'}"${swatchAttr(item)}></i>`).join('');
  const rows = visible
    .map((item) => `<li class="rl"><b>${esc(item.type)}</b> — ${esc(`${item.name} · ${item.colorName}`)}</li>`)
    .join('');
  return (
    `<span class="dots">${dots}</span><ul>${rows}</ul>` +
    `<span class="tag">${weatherPills}<span class="pill">${esc(scale.describe(mask))} °C</span></span>${note}`
  );
}

const pill = (weather) =>
  weather === 'rain' ? '<span class="pill rain">дождь</span>' : '<span class="pill">сухо</span>';

/** Готовый образ: кнопка, которая выбирает его вещи. */
export function lookCardMarkup(model, look, index, mask) {
  const [outer, ...rest] = look.ids;
  const ids = [outer || 'none', ...(look.ins ? [look.ins] : []), ...(look.tee ? [look.tee] : []), ...rest];
  const items = ids.map((id) => (id ? model.byId[id] : null));
  const body = lookBody(items, model.scale, mask, pill(look.weather), `<span class="note">${esc(look.note)}</span>`);
  return `<button type="button" class="look" data-look="${index}">${body}</button>`;
}

/** Образ из подбора «5 образов». */
export function suggestionMarkup(model, candidate) {
  const pills =
    (candidate.dry ? '<span class="pill">сухо</span>' : '') +
    (candidate.rain ? '<span class="pill rain">дождь</span>' : '');
  return `<div class="look">${lookBody(candidate.parts, model.scale, candidate.mask, pills, '')}</div>`;
}

/** Случайное сочетание с пояснением оценки цвета. */
export function randomLookMarkup(model, result) {
  const note = `<span class="note">Цвет проверен: ${esc(result.evaluation.reasons.join('; '))}.</span>`;
  return `<div class="look look--static">${lookBody(result.parts, model.scale, result.mask, '', note)}</div>`;
}

export const emptyMarkup = (text) => `<p class="empty">${esc(text)}</p>`;
