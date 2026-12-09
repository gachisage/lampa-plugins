/*
 * BWA Priority — источники BWA по приоритету.
 *
 * BWA сам ставит первым источник, который идёт первым в его списке: Fovea, а если её нет — HDVB.
 * Плагин после открытия BWA смотрит, какие источники нашли тайтл, и включает первый
 * из вашего порядка (по умолчанию Fovea → VeoVeo → Zetflix).
 *
 * Если для тайтла вы сами выбрали источник в BWA, при следующем открытии включается он:
 * BWA записывает выбор в bwa_title_src, но сам к нему не возвращается. Свой автоматический
 * выбор плагин отличает от ручного по собственной записи.
 * Если ни одного источника из списка у тайтла нет, остаётся выбор BWA.
 *
 * Список источников и смену источника плагин берёт у открытого экрана BWA
 * (pickSource / changeBalanser), меню выбора при этом не показывается.
 * Код на ES5 для старых ТВ.
 */
(function () {
  'use strict';

  if (window.bwa_priority_loaded) return;
  window.bwa_priority_loaded = true;

  var COMPONENT = 'bwa_priority';
  var BWA_COMPONENT = 'bwa_online';
  var SETTING = {
    enabled: 'bwa_priority_enabled',
    slots: ['bwa_priority_1', 'bwa_priority_2', 'bwa_priority_3']
  };
  var DEFAULTS = ['peregon', 'veoveo', 'zetflix'];
  var NONE = 'none';
  var AUTO_KEY = 'bwa_priority_auto';
  var AUTO_LIMIT = 300;
  var TITLE_SRC_KEY = 'bwa_title_src';

  // Ключи источников BWA и их названия в меню «Источник»
  var SOURCES = {
    peregon: 'Fovea',
    veoveo: 'VeoVeo',
    zetflix: 'Zetflix',
    hdvb: 'HDVB',
    videodb: 'VideoDB',
    rutubemovie: 'RutubeMovie',
    vkmovie: 'VkMovie',
    kinogo: 'Kinogo',
    collaps: 'Collaps',
    kodik: 'Kodik',
    kinotochka: 'Kinotochka',
    uakino: 'UaKino (UA)'
  };

  var POLL = 300;
  var WAIT_LIMIT = 20000;
  // Список может дополниться ответом медленного источника — ждём, пока он не меняется
  var SETTLE = 1200;

  var ICON = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" d="M4 6h10M4 12h7M4 18h4M17 5v14m0 0-3-3m3 3 3-3"/></svg>';

  var watching = null;

  function isOn() {
    var value = Lampa.Storage.get(SETTING.enabled, 'true');
    return value === true || value === 'true';
  }

  function readObject(key) {
    var value = Lampa.Storage.get(key, '{}');
    return value && typeof value === 'object' ? value : {};
  }

  function priority() {
    var list = [];
    SETTING.slots.forEach(function (name, index) {
      var key = Lampa.Storage.get(name, DEFAULTS[index]);
      if (key && key !== NONE && SOURCES[key] && list.indexOf(key) < 0) list.push(key);
    });
    return list;
  }

  function rememberAuto(id, key) {
    var auto = readObject(AUTO_KEY);
    delete auto[id];
    auto[id] = key;
    var ids = Object.keys(auto);
    ids.slice(0, Math.max(0, ids.length - AUTO_LIMIT)).forEach(function (old) { delete auto[old]; });
    Lampa.Storage.set(AUTO_KEY, auto);
  }

  // Источник выбран вручную, если BWA помнит его для тайтла, а плагин такого не ставил
  function chosenByUser(id) {
    var saved = readObject(TITLE_SRC_KEY)[id];
    return !!saved && readObject(AUTO_KEY)[id] !== saved;
  }

  // { keys: [...], selected } из меню «Источник» без показа меню; null — BWA ещё не готов
  function readSources(component) {
    if (!component || typeof component.pickSource !== 'function') return null;
    var captured = null;
    var show = Lampa.Select.show;
    Lampa.Select.show = function (params) { captured = params; };
    try {
      component.pickSource();
    } catch (e) {
      captured = null;
    } finally {
      Lampa.Select.show = show;
    }
    if (!captured || !captured.items) return null;

    var result = { keys: [], selected: '' };
    captured.items.forEach(function (item) {
      if (!item || !item.source) return;
      result.keys.push(item.source);
      if (item.selected) result.selected = item.source;
    });
    return result.selected ? result : null;
  }

  function stopWatching() {
    if (!watching) return;
    clearInterval(watching.timer);
    watching = null;
  }

  function tick() {
    var state = watching;
    var active = Lampa.Activity.active() || {};
    if (active.activity !== state.activity || Date.now() - state.started > WAIT_LIMIT) return stopWatching();

    var sources = readSources(state.activity.component);
    if (!sources) return;

    var signature = sources.keys.join(',');
    if (signature !== state.signature) {
      state.signature = signature;
      state.stableSince = Date.now();
      return;
    }
    if (Date.now() - state.stableSince < SETTLE) return;

    stopWatching();
    var manual = chosenByUser(state.id) ? readObject(TITLE_SRC_KEY)[state.id] : '';
    if (manual && sources.keys.indexOf(manual) >= 0) {
      if (manual !== sources.selected) state.activity.component.changeBalanser(manual);
      return;
    }
    var best = priority().filter(function (key) { return sources.keys.indexOf(key) >= 0; })[0];
    if (!best || best === sources.selected) return;

    rememberAuto(state.id, best);
    state.activity.component.changeBalanser(best);
  }

  function onActivity(event) {
    if (!event || event.type !== 'start') return;
    if (event.component !== BWA_COMPONENT) return stopWatching();
    if (!isOn()) return;

    var active = Lampa.Activity.active() || {};
    var movie = active.movie;
    if (!active.activity || !movie || !movie.id) return;
    // Возврат из плеера на тот же экран BWA — источник уже выбран
    if (active.activity.bwa_priority_done) return;
    active.activity.bwa_priority_done = true;

    stopWatching();
    watching = {
      activity: active.activity,
      id: String(movie.id),
      started: Date.now(),
      signature: '',
      stableSince: 0,
      timer: setInterval(function () { if (watching) tick(); }, POLL)
    };
  }

  // ─────────────────────────────────────────────────────────────
  //  Настройки
  // ─────────────────────────────────────────────────────────────

  function addSettings() {
    if (!Lampa.SettingsApi) return;
    Lampa.SettingsApi.addComponent({ component: COMPONENT, name: 'Источники BWA', icon: ICON });

    Lampa.SettingsApi.addParam({
      component: COMPONENT,
      param: { name: SETTING.enabled, type: 'trigger', 'default': true },
      field: {
        name: 'Источник по приоритету',
        description: 'Включать первый источник из списка ниже, который нашёл тайтл. Если для тайтла вы выбирали источник сами, включается он'
      }
    });

    var values = {};
    Object.keys(SOURCES).forEach(function (key) { values[key] = SOURCES[key]; });
    values[NONE] = 'Не использовать';
    var titles = ['Первый', 'Второй', 'Третий'];

    SETTING.slots.forEach(function (name, index) {
      Lampa.SettingsApi.addParam({
        component: COMPONENT,
        param: { name: name, type: 'select', values: values, 'default': DEFAULTS[index] },
        field: { name: titles[index] + ' источник' }
      });
    });

    Lampa.SettingsApi.addParam({
      component: COMPONENT,
      param: { name: 'bwa_priority_reset', type: 'button' },
      field: {
        name: 'Забыть ручной выбор',
        description: 'Источники, выбранные вручную для отдельных тайтлов, снова будут выбираться по приоритету'
      },
      onChange: function () {
        Lampa.Storage.set(TITLE_SRC_KEY, {});
        Lampa.Storage.set(AUTO_KEY, {});
        if (Lampa.Noty) Lampa.Noty.show('Ручной выбор источников забыт');
      }
    });
  }

  function start() {
    addSettings();
    Lampa.Listener.follow('activity', onActivity);
  }

  if (window.appready) start();
  else {
    Lampa.Listener.follow('app', function (e) {
      if (e.type === 'ready') start();
    });
  }
})();
