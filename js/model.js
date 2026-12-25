/**
 * Модель сезона: вещи с температурными масками, все допустимые комбинации (outfits)
 * и готовые образы. Не зависит от DOM, поэтому легко проверяется в тестах.
 */
import {SEASONS} from './data/seasons.js';
import {INSULATION_LABELS, LAYER_LABELS} from './config.js';
import {createScale} from './lib/temperature.js';
import {ITEM_COLORS} from './data/colors.js';
import {evaluateColors, colorFamily} from './lib/color.js';

/** Объёмные слои, которые не надеваются вместе с утеплением под куртку. */
const BULKY_KINDS = ['hd', 'fl'];

/**
 * Температуры, при которых слой можно носить под курткой (или без неё, если куртка — «без верхней одежды»).
 * ins — необязательное утепление между курткой и слоем (лайнер или жилет): сдвигает диапазон вниз,
 * а худи и флиска с ним не носятся (слишком объёмно).
 * @returns {number} маска температур
 */
export function layerMask(scale, jacket, layer, ins = null) {
  if (!jacket || jacket.isNone) {
    return ins ? 0 : layer.outerMask;
  }
  if (ins && (!jacket.ins || !jacket.ins.includes(ins.kind) || BULKY_KINDS.includes(layer.kind))) {
    return 0;
  }
  /*
   * wear у куртки: какие типы слоёв под неё можно и в каком диапазоне температур.
   * shift у слоя сдвигает этот диапазон: плотный свитер (-2) греет сильнее, тонкий (+2) слабее.
   */
  const range = jacket.wear && jacket.wear[layer.kind];
  if (!range) {
    return 0;
  }
  if (jacket.lightOnly && jacket.lightOnly.includes(layer.kind) && !(layer.shift > 0)) {
    return 0;
  }
  const shift = layer.shift || 0;
  const [insLow, insHigh] = ins ? ins.shift : [0, 0];
  /* floor: ниже этой температуры куртку не носят, даже с самым тёплым слоем */
  const low = Math.max(range[0] + shift + insLow, jacket.floor ?? -Infinity);
  const high = range[1] + shift + insHigh;
  return low > high ? 0 : scale.mask(low, high);
}

/** Не годится под дождь: сама куртка или утепление, которое под этой курткой намокнет. */
export const rainBlocked = (jacket, ins) => !!jacket.noRain || !!(ins && ins.noRain && !jacket.waterproof);

function describeType(item, group) {
  if (item.slot === 'o' && item.showWithLayers) {
    return 'Овершот';
  }
  if (item.slot === 'o') {
    return group === 'Жилетки' ? 'Жилетка' : 'Куртка';
  }
  if (item.slot === 'i') {
    return INSULATION_LABELS[item.kind] || 'Утепление';
  }
  if (item.slot === 't' || item.slot === 'm') {
    return LAYER_LABELS[item.kind] || 'Слой';
  }
  if (item.slot === 'b') {
    return 'Штаны';
  }
  if (item.slot === 's') {
    return 'Обувь';
  }
  if (item.slot === 'h') {
    return group === 'Кепки' ? 'Кепка' : 'Шапка';
  }
  if (item.slot === 'bg') {
    return 'Сумка';
  }
  return 'Шарф';
}

function withSlot(items, slot) {
  return items.map((item) => ({...item, slot, type: describeType({...item, slot}, item.group)}));
}

/** Слоты образа в порядке отображения: куртка, [утепление], [футболка], слой, низ, обувь, головной убор, шарф. */
export function lookPairs(model, look) {
  const [outer, layer, bottom, shoe, head, scarf] = look.ids;
  const layerItem = model.byId[layer];
  const pairs = [
    ['o', outer],
    ...(look.ins ? [['i', look.ins]] : []),
    [layerItem.kind === 'tee' ? 't' : 'm', layer],
    ['b', bottom],
    ['s', shoe],
    ['h', head],
    ['sc', scarf || 'nosc'],
  ];
  if (look.tee && layerItem.kind !== 'tee') {
    pairs.splice(look.ins ? 2 : 1, 0, ['t', look.tee]);
  }
  return pairs;
}

/** Температуры, при которых готовый образ работает (учитывает дождь, обувь и аксессуары). */
export function lookMask(model, look) {
  const [outer, layer, bottom, shoe, head, scarf] = look.ids.map((id) => (id ? model.byId[id] : null));
  let mask = layerMask(model.scale, outer, layer, look.ins ? model.byId[look.ins] : null);
  if (look.weather === 'rain') {
    if (rainBlocked(outer, look.ins ? model.byId[look.ins] : null) || bottom.noRain) {
      return 0;
    }
    mask &= bottom.mask & shoe.rainMask;
  } else {
    mask &= bottom.mask & shoe.dryMask;
  }
  if (head) {
    mask &= head.mask;
  }
  if (scarf) {
    mask &= scarf.mask;
  }
  return mask;
}

/** К готовым образам с обычным слоем подбирается футболка с лучшей оценкой цвета. */
function assignTees(model) {
  model.looks.forEach((look) => {
    look.tee = null;
    const [outer, layerId] = look.ids;
    const layer = model.byId[layerId];
    if (layer.kind === 'tee') {
      return;
    }
    let best = null;
    let bestValue = -99;
    model.tees.forEach((tee, index) => {
      const parts = [outer, look.ins, tee.id, ...look.ids.slice(1)].filter(Boolean).map((id) => model.byId[id]);
      const evaluation = evaluateColors(parts);
      if (!evaluation) {
        return;
      }
      const value = evaluation.score * 10 + (colorFamily(tee.hex) !== colorFamily(layer.hex) ? 3 : 0) - index * 0.1;
      if (value > bestValue) {
        bestValue = value;
        best = tee;
      }
    });
    if (best) {
      look.tee = best.id;
    }
  });
}

/**
 * @param {string} seasonKey Ключ сезона из SEASONS
 * @param {import('./data/seasons.js').SeasonConfig} [season] Описание сезона, если его нет в SEASONS (например, лето для поездок)
 */
export function buildModel(seasonKey, season = SEASONS[seasonKey]) {
  const scale = createScale(...season.range);
  const data = season.data();

  const noJacket = {
    id: 'none',
    slot: 'o',
    type: 'Куртка',
    isNone: true,
    name: 'Без верхней одежды',
    colorName: 'только средний слой',
    hex: null,
  };
  const noScarf = {
    id: 'nosc',
    slot: 'sc',
    type: 'Шарф',
    isNone: true,
    name: 'Без шарфа',
    colorName: 'пропустить шарф',
    hex: null,
    mask: scale.all,
  };

  const noBag = {
    id: 'nobg',
    slot: 'bg',
    type: 'Сумка',
    isNone: true,
    name: 'Без сумки',
    colorName: 'пропустить сумку',
    hex: null,
  };

  const outer = withSlot(data.outer, 'o');
  const insulation = withSlot(data.insulation || [], 'i');
  const layers = data.layers.map((layer) => {
    const slot = layer.kind === 'tee' ? 't' : 'm';
    return {
      ...layer,
      slot,
      type: describeType({...layer, slot}, layer.group),
      outerMask: layer.outer ? scale.mask(...layer.outer) : 0,
    };
  });
  const bottoms = withSlot(data.bottoms, 'b').map((item) => ({...item, mask: scale.mask(...item.range)}));
  const shoes = withSlot(data.shoes, 's').map((item) => ({
    ...item,
    dryMask: item.dry ? scale.mask(...item.dry) : 0,
    rainMask: item.rain ? scale.mask(...item.rain) : 0,
  }));
  const headwear = withSlot(data.headwear, 'h').map((item) => ({...item, mask: scale.mask(...item.range)}));
  const scarves = withSlot(data.scarves, 'sc').map((item) => ({...item, mask: scale.mask(...item.range)}));
  const bags = withSlot(data.bags || [], 'bg');

  const byId = {};
  [
    ...outer,
    ...insulation,
    ...layers,
    ...bottoms,
    ...shoes,
    ...headwear,
    ...scarves,
    ...bags,
    noJacket,
    noScarf,
    noBag,
  ].forEach((item) => {
    byId[item.id] = item;
    const colors = ITEM_COLORS[item.id] || (item.hex ? [item.hex] : []);
    item.colors = colors.map((color) => (typeof color === 'string' ? color : color.hex));
    if (colors.some((color) => typeof color !== 'string')) {
      item.colorShares = colors.map((color) => (typeof color === 'string' ? null : color.share));
    }
  });

  const model = {
    key: seasonKey,
    season,
    scale,
    noJacket,
    noScarf,
    noBag,
    outer,
    insulation,
    layers,
    bottoms,
    shoes,
    headwear,
    scarves,
    bags,
    tees: layers.filter((layer) => layer.kind === 'tee'),
    byId,
    outfits: [],
    looks: season.looks.map((look) => ({
      weather: look.weather,
      ids: [look.outer, look.layer, look.bottom, look.shoe, look.head, look.scarf],
      ins: look.ins || null,
      note: look.note,
      tee: null,
    })),
  };

  /* Все комбинации: куртка × утепление (или без него) × слой × низ × обувь, с масками сухо/дождь */
  const addOutfits = (jacket, ins, layer) => {
    const withLayer = layerMask(scale, jacket, layer, ins);
    if (!withLayer) {
      return;
    }
    const inRain = rainBlocked(jacket, ins) ? 0 : withLayer;
    for (const bottom of bottoms) {
      const dryBottom = withLayer & bottom.mask;
      /* Светлые штаны в дождь не предлагаются: брызги из-под ног */
      const rainBottom = bottom.noRain ? 0 : inRain & bottom.mask;
      if (!dryBottom && !rainBottom) {
        continue;
      }
      for (const shoe of shoes) {
        const dry = dryBottom & shoe.dryMask;
        const rain = rainBottom & shoe.rainMask;
        if (dry || rain) {
          model.outfits.push({o: jacket.id, i: ins ? ins.id : null, m: layer.id, b: bottom.id, s: shoe.id, dry, rain});
        }
      }
    }
  };
  for (const jacket of [noJacket, ...outer]) {
    for (const ins of [null, ...insulation]) {
      for (const layer of layers) {
        addOutfits(jacket, ins, layer);
      }
    }
  }

  assignTees(model);
  return model;
}
