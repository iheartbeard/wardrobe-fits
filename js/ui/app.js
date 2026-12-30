/**
 * Приложение: состояние выбора, отрисовка и обработчики событий.
 * Вся работа с DOM собрана здесь, расчёты лежат в model.js, selection.js и suggest.js.
 */
import {SLOTS, WEATHER_FILTERS, STORAGE_KEYS, DEFAULT_LOCATION} from '../config.js';
import {SEASONS, seasonForDate} from '../data/seasons.js';
import {buildModel, lookPairs} from '../model.js';
import {formatTemp} from '../lib/temperature.js';
import {cardStates, computeAvailability, emptySelection, matchLook} from '../selection.js';
import {pickFive, pickRandom} from '../suggest.js';
import {
  bandButtonsMarkup,
  chipMarkup,
  emptyMarkup,
  lookCardMarkup,
  randomLookMarkup,
  sectionsMarkup,
  seasonButtonsMarkup,
  suggestionMarkup,
  weatherButtonsMarkup,
} from './templates.js';

const FOOTNOTE =
  'Недоступными страница отмечает вещи, которые не подходят по температуре, слоям или погоде. Готовые образы подобраны вручную. Случайное сочетание проходит проверку цвета по теории: отсекаются только пары ярких насыщенных цветов, которые не соседние и не дополнительные (например, чистый красный с насыщенным зелёным). Землистые и приглушённые тона сочетаются свободно. Hex у Barbour Rokig примерный.';

function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* хранилище может быть недоступно (приватный режим), приложение работает и без него */
  }
}

/**
 * @param {Document} doc
 * @returns {{setWeather: (weather: {t: number, rain?: boolean, soon?: boolean, place?: string}) => void}}
 */
export function createApp(doc) {
  const $ = (id) => doc.getElementById(id);

  const state = {
    seasonKey: seasonForDate(),
    model: null,
    bands: [],
    bandKey: 'all',
    band: 0,
    weather: 'any',
    selection: emptySelection(),
    forecast: {
      now: {lo: 17, hi: 17, rain: false, soon: false, place: DEFAULT_LOCATION.place},
      today: null,
      tomorrow: null,
    },
    hits: [],
    /* Прогноз получен (из кэша или свежий): тогда по умолчанию выбрана полоса «Сейчас» */
    hasWeather: false,
    /* Полосу выбрали вручную: прогноз её больше не переключает */
    bandChosen: false,
  };

  /** Полоса по умолчанию: «Сейчас», когда известна погода и она в пределах сезона, иначе весь диапазон. */
  function defaultBandKey() {
    const now = state.bands.find((b) => b.key === 'now');
    return state.hasWeather && now && now.mask ? 'now' : 'all';
  }

  function applyDefaultBand() {
    state.bandChosen = false;
    state.bandKey = defaultBandKey();
    state.band = state.bands.find((b) => b.key === state.bandKey).mask;
    state.weather = 'any';
    syncWeatherFilter();
  }

  /** Полоса и фильтр погоды такие же, как по умолчанию. */
  function isDefaultBand() {
    if (defaultBandKey() === 'now') {
      return state.bandKey === 'now' && state.weather === (state.forecast.now.rain ? 'rain' : 'dry');
    }
    return state.bandKey === 'all' && state.weather === 'any';
  }

  /* Полосы температур: весь диапазон, полосы сезона и полосы погоды («Сейчас», «Сегодня до 23:00», «Завтра») */
  function buildBands() {
    const {scale, season} = state.model;
    state.bands = [
      {key: 'all', label: 'Весь диапазон', mask: scale.all},
      ...season.bands.map(([key, lo, hi]) => ({
        key,
        label: `${formatTemp(lo)}…${formatTemp(hi)}`,
        mask: scale.mask(lo, hi),
      })),
    ];
    updateWeatherBands();
  }

  /** Подпись полосы погоды: место, диапазон ощущаемой температуры и дождь. */
  function weatherLabel(title, data) {
    const {scale} = state.model;
    const span = data.lo === data.hi ? formatTemp(data.lo) : `${formatTemp(data.lo)}…${formatTemp(data.hi)}`;
    const rain = data.rain ? (data.soon ? ', скоро дождь' : ', дождь') : '';
    const outOfSeason = data.hi < scale.min || data.lo > scale.max;
    return `${title} · ${data.place}: ${span} ощущ.${rain}${outOfSeason ? ' (вне сезона)' : ''}`;
  }

  /** Пересобирает полосы погоды («Сегодня» и «Завтра» есть, только когда получен почасовой прогноз). */
  function updateWeatherBands() {
    const {scale} = state.model;
    state.bands = state.bands.filter((band) => band.rain === undefined);
    const make = (key, title, data) => ({
      key,
      label: weatherLabel(title, data),
      mask: scale.mask(data.lo, data.hi),
      rain: data.rain,
    });
    state.bands.push(make('now', 'Сейчас', state.forecast.now));
    if (state.forecast.today) {
      state.bands.push(make('today', 'Сегодня до 23:00', state.forecast.today));
    }
    if (state.forecast.tomorrow) {
      state.bands.push(make('tomorrow', 'Завтра', state.forecast.tomorrow));
    }
    const current = state.bands.find((band) => band.key === state.bandKey);
    if (current) {
      state.band = current.mask;
    } else if (state.bandKey === 'today' || state.bandKey === 'tomorrow') {
      state.bandKey = 'all';
      state.band = scale.all;
    }
  }

  /** Фильтр дождя подстраивается под выбранную полосу погоды. */
  function syncWeatherFilter() {
    const band = state.bands.find((b) => b.key === state.bandKey);
    if (band && band.rain !== undefined) {
      state.weather = band.rain ? 'rain' : 'dry';
    }
  }

  function renderControls() {
    $('seasons').innerHTML = seasonButtonsMarkup(SEASONS, state.seasonKey);
    $('bands').innerHTML = bandButtonsMarkup(state.bands, state.bandKey);
    $('wx').innerHTML = weatherButtonsMarkup(WEATHER_FILTERS, state.weather);
    $('sections').innerHTML = sectionsMarkup(state.model);
  }

  const currentState = () => ({selection: state.selection, weather: state.weather, band: state.band});

  function renderLooks() {
    const {model} = state;
    const rows = [];
    model.looks.forEach((look, index) => {
      const mask = matchLook(model, currentState(), look);
      if (mask) {
        rows.push(lookCardMarkup(model, look, index, mask));
      }
    });
    $('lgrid').innerHTML =
      rows.join('') ||
      emptyMarkup(
        'Под текущий выбор готовых образов нет. Список сочетаний выше всё равно учитывает температуру, слои и погоду.',
      );
    $('foot').textContent = FOOTNOTE;
  }

  /** Пересчитывает доступность и подсветку карточек и перерисовывает сводку и готовые образы. */
  function update() {
    const {model, selection} = state;
    const availability = computeAvailability(model, currentState());
    state.hits = availability.hits;
    const states = cardStates(model, currentState(), availability);

    doc.querySelectorAll('.card').forEach((card) => {
      const info = states.get(`${card.dataset.slot}:${card.dataset.id}`);
      card.setAttribute('aria-pressed', info.chosen);
      card.disabled = info.disabled;
      card.classList.toggle('ideal', info.ideal);
      card.classList.toggle('fit', info.fit);
    });

    $('count').textContent = `Сочетаний: ${availability.count.toLocaleString('ru-RU')}`;
    const chips = SLOTS.filter((slot) => selection[slot]).map((slot) => chipMarkup(model.byId[selection[slot]]));
    $('chips').innerHTML = chips.join('') || '<span class="note">Ничего не выбрано. Нажми на любую карточку.</span>';
    $('reset').disabled = !SLOTS.some((slot) => selection[slot]) && isDefaultBand();
    renderLooks();
    $('rndout').innerHTML = '';
    $('fiveout').innerHTML = '';
    $('five').disabled = !selection.s;
    $('fivehint').textContent = selection.s
      ? ''
      : 'Выбери пару обуви ниже, и я подберу пять разных образов с разбросом по температуре.';
  }

  function render() {
    renderControls();
    update();
  }

  function applySeason(key) {
    state.seasonKey = key;
    state.model = buildModel(key);
    state.selection = emptySelection();
    state.bandKey = 'all';
    buildBands();
    applyDefaultBand();
    doc.body.dataset.season = key;
    doc.title = 'Гардероб';
    $('h1').textContent = state.model.season.title;
    $('heroP').textContent = state.model.season.hero;
    render();
  }

  function resetSelection() {
    state.selection = emptySelection();
  }

  /** Сегодняшняя дата по местному времени: 2026-12-30. */
  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /* Обработчики */
  function onCardClick(card) {
    const {slot, id} = card.dataset;
    state.selection[slot] = state.selection[slot] === id ? null : id;
    update();
  }

  function onSeasonClick(button) {
    if (button.dataset.season === state.seasonKey) {
      return;
    }
    /* Ручной выбор сезона действует до конца дня, потом снова сезон по дате */
    writeStorage(STORAGE_KEYS.season, `${button.dataset.season}|${todayKey()}`);
    applySeason(button.dataset.season);
  }

  function onBandClick(button) {
    state.bandChosen = true;
    state.bandKey = button.dataset.band;
    state.band = state.bands.find((b) => b.key === state.bandKey).mask;
    syncWeatherFilter();
    resetSelection();
    render();
  }

  function onWeatherClick(button) {
    state.weather = button.dataset.wx;
    resetSelection();
    render();
  }

  function onLookClick(button) {
    const look = state.model.looks[Number(button.dataset.look)];
    resetSelection();
    lookPairs(state.model, look).forEach(([slot, id]) => {
      state.selection[slot] = id;
    });
    update();
    window.scrollTo({top: 0, behavior: 'smooth'});
  }

  doc.addEventListener('click', (event) => {
    const target = event.target;
    const card = target.closest('.card');
    if (card && !card.disabled) {
      onCardClick(card);
      return;
    }
    const season = target.closest('button[data-season]');
    if (season) {
      onSeasonClick(season);
      return;
    }
    const band = target.closest('[data-band]');
    if (band) {
      onBandClick(band);
      return;
    }
    const weather = target.closest('[data-wx]');
    if (weather) {
      onWeatherClick(weather);
      return;
    }
    const look = target.closest('.look[data-look]');
    if (look) {
      onLookClick(look);
      return;
    }
    const chip = target.closest('.chip[data-goto]');
    if (chip) {
      scrollToItem(chip.dataset.goto);
    }
  });

  /** Высота закреплённой панели (на телефоне закреплена сводка, на широком экране вся панель). */
  function stickyOffset() {
    const sticky = [doc.querySelector('.bar'), doc.querySelector('.sum')].find(
      (el) => el && getComputedStyle(el).position === 'sticky',
    );
    return sticky ? sticky.getBoundingClientRect().height : 0;
  }

  /** Подскролл к группе с карточкой вещи и короткая подсветка самой карточки. */
  function scrollToItem(id) {
    const card = doc.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
    if (!card) {
      return;
    }
    /* Группа с подзаголовком, иначе весь раздел, чтобы был виден его заголовок */
    const grp = card.closest('.grp');
    const sec = card.closest('.sec');
    const group = (grp && grp.querySelector('h3') ? grp : sec && sec.querySelector('h2')) || card;
    const view = doc.defaultView;
    const reduce = view.matchMedia && view.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const top = group.getBoundingClientRect().top + view.scrollY - stickyOffset() - 12;
    view.scrollTo({top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth'});
    card.classList.remove('flash');
    void card.offsetWidth;
    card.classList.add('flash');
    setTimeout(() => card.classList.remove('flash'), 1600);
  }

  $('reset').addEventListener('click', () => {
    resetSelection();
    applyDefaultBand();
    render();
  });

  $('five').addEventListener('click', () => {
    const picks = pickFive(state.model, currentState(), state.hits);
    $('fiveout').innerHTML = picks.length
      ? picks.map((candidate) => suggestionMarkup(state.model, candidate)).join('')
      : emptyMarkup('Под текущий выбор образов нет.');
  });

  $('rnd').addEventListener('click', () => {
    if (!state.hits.length) {
      $('rndout').innerHTML = emptyMarkup('Под текущий выбор сочетаний нет.');
      return;
    }
    const result = pickRandom(state.model, currentState(), state.hits);
    $('rndout').innerHTML = result
      ? randomLookMarkup(state.model, result)
      : emptyMarkup('Под текущий выбор не нашлось сочетания, которое проходит проверку по цвету.');
  });

  const [savedSeason, savedDay] = String(readStorage(STORAGE_KEYS.season) || '').split('|');
  applySeason(savedDay === todayKey() && SEASONS[savedSeason] ? savedSeason : seasonForDate());

  return {
    /**
     * Погода: полосы «Сейчас», «Сегодня до 23:00» и «Завтра». Если выбрана одна из них, обновляется и фильтр дождя.
     * @param {{place?: string, now: {t: number, rain?: boolean, soon?: boolean}, today?: {lo: number, hi: number, rain?: boolean} | null, tomorrow?: {lo: number, hi: number, rain?: boolean} | null}} weather
     */
    setWeather(weather) {
      const place = weather.place || state.forecast.now.place;
      const t = Math.round(weather.now.t);
      state.forecast.now = {lo: t, hi: t, rain: Boolean(weather.now.rain), soon: Boolean(weather.now.soon), place};
      const day = (data) =>
        data ? {lo: Math.round(data.lo), hi: Math.round(data.hi), rain: Boolean(data.rain), place} : null;
      state.forecast.today = day(weather.today);
      state.forecast.tomorrow = day(weather.tomorrow);
      updateWeatherBands();
      const first = !state.hasWeather;
      state.hasWeather = true;
      /* Первый прогноз переключает на «Сейчас», если полосу ещё не выбирали вручную и ничего не выбрано */
      if (first && !state.bandChosen && state.bandKey === 'all' && !SLOTS.some((slot) => state.selection[slot])) {
        applyDefaultBand();
      } else if (['now', 'today', 'tomorrow'].includes(state.bandKey)) {
        syncWeatherFilter();
        resetSelection();
      }
      render();
    },
  };
}
