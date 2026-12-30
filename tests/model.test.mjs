import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SEASONS} from '../js/data/seasons.js';
import {buildModel, layerMask, lookMask, lookPairs} from '../js/model.js';
import {cardStates, computeAvailability, emptySelection, matchLook} from '../js/selection.js';
import {pickFive, pickRandom} from '../js/suggest.js';

const stateOf = (model, patch = {}) => ({
  selection: emptySelection(),
  weather: 'any',
  band: model.scale.all,
  ...patch,
});

/* Детерминированный генератор для проверки подбора */
function seeded(seed = 7) {
  let x = seed;
  return () => {
    x = (x * 1664525 + 1013904223) % 4294967296;
    return x / 4294967296;
  };
}

for (const key of Object.keys(SEASONS)) {
  test(`${key}: id вещей уникальны, а образы ссылаются на существующие вещи`, () => {
    const model = buildModel(key);
    const ids = Object.keys(model.byId);
    const total = [
      model.noJacket,
      model.noScarf,
      model.noBag,
      ...model.outer,
      ...model.insulation,
      ...model.layers,
      ...model.bottoms,
      ...model.shoes,
      ...model.headwear,
      ...model.scarves,
      ...model.bags,
    ];
    assert.equal(ids.length, total.length);
    for (const look of model.looks) {
      look.ids.filter(Boolean).forEach((id) => assert.ok(model.byId[id], `нет вещи ${id}`));
    }
  });

  test(`${key}: каждый готовый образ работает хотя бы при одной температуре`, () => {
    const model = buildModel(key);
    model.looks.forEach((look, i) => assert.ok(lookMask(model, look), `образ ${i} недоступен`));
  });

  test(`${key}: без выбора доступно хотя бы одно сочетание и ничего не выбрано`, () => {
    const model = buildModel(key);
    const state = stateOf(model);
    const availability = computeAvailability(model, state);
    assert.ok(availability.count > 0);
    const states = cardStates(model, state, availability);
    assert.ok([...states.values()].every((s) => !s.chosen && !s.ideal && !s.fit));
  });
}

test('количество сочетаний без выбора совпадает с эталоном', () => {
  assert.equal(computeAvailability(buildModel('autumn'), stateOf(buildModel('autumn'))).count, 158931);
  assert.equal(computeAvailability(buildModel('winter'), stateOf(buildModel('winter'))).count, 46847);
  assert.equal(computeAvailability(buildModel('spring'), stateOf(buildModel('spring'))).count, 131574);
});

test('выбор вещи отключает несовместимые по температуре', () => {
  const model = buildModel('autumn');
  const state = stateOf(model, {band: model.scale.mask(20, 22)});
  const {available} = computeAvailability(model, state);
  assert.ok(!available.o.has('tra'), 'Transport носится максимум до +19, в +20…+22 недоступен');
  assert.ok(available.o.has('none'));
});

test('пуховый лайнер в дождь только под непромокаемой курткой', () => {
  const winter = buildModel('winter');
  const fleeceOverLiner = winter.looks.find((look) => look.ids[0] === 'rx' && look.ins === 'itai');
  assert.equal(matchLook(winter, stateOf(winter, {weather: 'rain'}), fleeceOverLiner), null);
  const autumn = buildModel('autumn');
  const rain = stateOf(autumn, {weather: 'rain', selection: {...emptySelection(), o: 'rok', i: 'itai'}});
  assert.ok(computeAvailability(autumn, rain).count > 0, 'Rokig с лайнером годится под дождь');
});

test('утепление под курткой опускает диапазон, а худи с ним не носится', () => {
  const model = buildModel('autumn');
  const {scale, byId} = model;
  const plain = layerMask(scale, byId.rok, byId.wdl);
  const lined = layerMask(scale, byId.rok, byId.wdl, byId.itai);
  assert.ok(scale.temps(lined)[0] < scale.temps(plain)[0]);
  assert.equal(layerMask(scale, byId.rok, byId.hc, byId.itai), 0);
  assert.equal(layerMask(scale, byId.ma1, byId.ssn, byId.itu), 0, 'под бомбер жилет не надевается');
});

test('lookPairs вставляет футболку под слой, но не под саму футболку', () => {
  const model = buildModel('autumn');
  const withLayer = model.looks.find((look) => model.byId[look.ids[1]].kind === 'sw');
  assert.ok(lookPairs(model, withLayer).some(([slot]) => slot === 't'));
  const withTee = model.looks.find((look) => model.byId[look.ids[1]].kind === 'tee');
  assert.equal(lookPairs(model, withTee).filter(([slot]) => slot === 't').length, 1);
});

test('«5 образов» возвращает до пяти разных образов под выбранную обувь', () => {
  const model = buildModel('autumn');
  const state = stateOf(model, {selection: {...emptySelection(), s: 'gnyc'}});
  const {hits} = computeAvailability(model, state);
  const picks = pickFive(model, state, hits, seeded());
  assert.ok(picks.length > 0 && picks.length <= 5);
  picks.forEach((pick) => assert.equal(pick.slots.s, 'gnyc'));
  assert.equal(new Set(picks.map((p) => Object.values(p.slots).join('|'))).size, picks.length);
});

test('случайное сочетание проходит проверку цвета', () => {
  const model = buildModel('winter');
  const state = stateOf(model);
  const {hits} = computeAvailability(model, state);
  const result = pickRandom(model, state, hits, seeded());
  assert.ok(result && result.evaluation);
});

test('дополнительные цвета: первый совпадает с основным hex, id существуют', async () => {
  const {ITEM_COLORS} = await import('../js/data/colors.js');
  const known = new Set();
  for (const key of Object.keys(SEASONS)) {
    const model = buildModel(key);
    Object.values(model.byId).forEach((item) => {
      known.add(item.id);
      if (ITEM_COLORS[item.id]) {
        assert.equal(item.colors[0], item.hex, `${item.id}: первый цвет должен совпадать с hex`);
      }
      if (item.hex) {
        assert.ok(item.colors.length >= 1);
      }
    });
  }
  Object.keys(ITEM_COLORS).forEach((id) => assert.ok(known.has(id), `нет вещи ${id}`));
});

test('золото — лучшие по цвету в группе, если готового образа нет; остальные улучшающие — синие', () => {
  const model = buildModel('autumn');
  const state = stateOf(model, {selection: {...emptySelection(), o: 'tai', m: 'ha2', s: 'gnyc'}});
  const states = cardStates(model, state, computeAvailability(model, state));
  const bottoms = [...states].filter(([key]) => key.startsWith('b:')).map(([, value]) => value);
  assert.ok(
    bottoms.some((value) => value.ideal),
    'есть лучший вариант',
  );
  assert.ok(
    bottoms.some((value) => value.fit),
    'есть и просто подходящие',
  );
  assert.ok(!bottoms.some((value) => value.ideal && value.fit));
});

test('сумки доступны при любой температуре и подбираются к образам по цвету', () => {
  for (const key of Object.keys(SEASONS)) {
    const model = buildModel(key);
    assert.equal(model.bags.length, 3);
    const state = stateOf(model, {band: model.scale.mask(model.scale.min, model.scale.min)});
    const {available} = computeAvailability(model, state);
    model.bags.forEach((bag) => assert.ok(available.bg.has(bag.id), `${key}: ${bag.id} недоступна`));
  }
  const model = buildModel('autumn');
  const state = stateOf(model);
  const {hits} = computeAvailability(model, state);
  let seed = 7;
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const picks = pickFive(model, state, hits, rng);
  assert.ok(picks.length);
  picks.forEach((pick) => assert.ok(pick.slots.bg, 'у образа есть решение по сумке'));
  assert.ok(
    picks.some((pick) => pick.parts.some((item) => item.slot === 'bg')),
    'хотя бы к одному образу подобрана сумка',
  );

  const withBag = stateOf(model, {selection: {...emptySelection(), bg: 'tps'}});
  const chosen = pickFive(model, withBag, computeAvailability(model, withBag).hits, rng);
  chosen.forEach((pick) => assert.equal(pick.slots.bg, 'tps'));
});

test('бегунок Topologie перекликается с красной кепкой, но не с коричневой курткой', async () => {
  const {bagEcho, evaluateColors} = await import('../js/lib/color.js');
  const model = buildModel('autumn');
  const bag = model.byId.tps;
  assert.ok(bagEcho([bag, model.byId.cDi]));
  assert.ok(bagEcho([bag, model.byId.cP1]));
  assert.ok(!bagEcho([bag, model.byId.cK]));
  const look = [model.byId.cP1, model.byId.bel];
  assert.ok(evaluateColors([...look, bag]).reasons.includes('цвет сумки перекликается с образом'));
  assert.ok(!evaluateColors([...look, model.byId.bvg]).reasons.includes('цвет сумки перекликается с образом'));
});

test('если ни одна кепка не улучшает сочетание, золотом подсвечиваются лучшие из не ухудшающих', () => {
  const model = buildModel('autumn');
  const state = stateOf(model, {selection: {...emptySelection(), o: 'urso', m: 'ssn', b: 'be'}});
  const states = cardStates(model, state, computeAvailability(model, state));
  const caps = model.headwear.map((item) => states.get(`h:${item.id}`));
  assert.ok(
    caps.some((st) => st.ideal),
    'хотя бы одна кепка подсвечена',
  );
});

test('сезон по дате следует климату Бискайи', async () => {
  const {seasonForDate} = await import('../js/data/seasons.js');
  const on = (m, d) => seasonForDate(new Date(2027, m - 1, d));
  assert.equal(on(11, 14), 'autumn');
  assert.equal(on(11, 15), 'winter');
  assert.equal(on(3, 15), 'winter');
  assert.equal(on(3, 16), 'spring');
  assert.equal(on(7, 10), 'spring', 'лета пока нет, вместо него весна');
  assert.equal(on(9, 25), 'autumn');
});
