/*
 * Smart Search — поиск, который находит больше и отвечает при наборе.
 *
 * 1. Выдача при наборе. Сама Лампа ищет только с 3 букв и через 2,5 секунды после последнего
 *    нажатия. Плагин запускает поиск через 0,3 секунды после каждой буквы, начиная со второй.
 * 2. Умный поиск TMDB. TMDB ищет по началу слов: «факер» находит «Знакомство с Факерами»,
 *    а «факеры» — уже нет. Если по запросу нашлось мало, плагин пробует ещё варианты
 *    и добавляет их результаты после основных:
 *      • основа слова без окончания («факеры» → «факер»);
 *      • запрос в другой раскладке («vfnhbwf» → «матрица»);
 *      • последнее слово без 1–2 последних букв (опечатка в конце: «престолв» → «престол») —
 *        только если первые два варианта ничего не добавили.
 *
 * Плагин подключается к экрану поиска через события Lampa.Search и источника поиска,
 * сам поиск делает тот же источник TMDB, что и Лампа. Код на ES5 для старых ТВ.
 */
(function () {
  'use strict';

  if (window.smart_search_loaded) return;
  window.smart_search_loaded = true;

  var SETTING = {
    live: 'smart_search_live',
    smart: 'smart_search_fuzzy'
  };

  var LIVE_DELAY = 300;
  var LIVE_MIN = 2;
  // Лампа ищет только с 3 символов: короткий запрос дополняем пробелами, TMDB их отбрасывает
  var LAMPA_MIN = 3;
  var FEW_RESULTS = 6;
  var MAX_VARIANTS = 3;
  var STEM_MIN = 3;
  var TRIM_MIN = 5;
  var TMDB_TITLE = /^tmdb$/i;

  // Окончания по убыванию длины: отрезается самое длинное, если от слова остаётся хотя бы 3 буквы
  var RU_ENDINGS = ['иями', 'ями', 'ами', 'ого', 'его', 'ому', 'ему', 'ыми', 'ими', 'ией', 'ях', 'ах', 'ов', 'ев',
    'ей', 'ой', 'ий', 'ый', 'ая', 'яя', 'ое', 'ее', 'ые', 'ие', 'ую', 'юю', 'ам', 'ям', 'ом', 'ем', 'ью',
    'у', 'ю', 'а', 'я', 'ы', 'и', 'е', 'о', 'ь', 'й'];
  var EN_ENDINGS = ['ies', 'es', 's', "'s"];

  var EN_KEYS = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
  var RU_KEYS = 'йцукенгшщзхъфывапролджэячсмитьбюё';

  function isOn(name) {
    var value = Lampa.Storage.get(name, 'true');
    return value === true || value === 'true';
  }

  // ─────────────────────────────────────────────────────────────
  //  Варианты запроса
  // ─────────────────────────────────────────────────────────────

  function normalize(text) {
    return String(text || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
  }

  function stemWord(word) {
    var endings = /[а-я]/.test(word) ? RU_ENDINGS : EN_ENDINGS;
    for (var i = 0; i < endings.length; i++) {
      var ending = endings[i];
      if (word.length - ending.length >= STEM_MIN && word.slice(-ending.length) === ending) {
        return word.slice(0, -ending.length);
      }
    }
    return word;
  }

  function swapLayout(text) {
    var hasLatin = /[a-z]/.test(text);
    var hasCyrillic = /[а-я]/.test(text);
    if (hasLatin === hasCyrillic) return '';
    var from = hasLatin ? EN_KEYS : RU_KEYS;
    var to = hasLatin ? RU_KEYS : EN_KEYS;
    var out = '';
    for (var i = 0; i < text.length; i++) {
      var index = from.indexOf(text.charAt(i));
      out += index >= 0 ? to.charAt(index) : text.charAt(i);
    }
    return out;
  }

  // Два этапа: сначала основа слова и раскладка; укороченное слово — только если они не помогли,
  // иначе в выдачу попадает лишнее («факеры» → «факе» → «Факел»)
  function variants(query) {
    var base = normalize(query);
    if (base.length < LAMPA_MIN) return [[], []];
    var words = base.split(' ');
    var used = [base];

    function stage(values) {
      var list = [];
      values.forEach(function (value) {
        value = normalize(value);
        if (value.length >= 2 && used.indexOf(value) < 0) {
          used.push(value);
          list.push(value);
        }
      });
      return list.slice(0, MAX_VARIANTS);
    }

    var first = [words.map(stemWord).join(' ')];
    // Раскладку меняем только у запроса латиницей: «vfnhbwf» → «матрица»
    if (/^[a-z\[\];',.`\s]+$/.test(base)) first.push(swapLayout(base));

    var second = [];
    var last = words[words.length - 1];
    if (last.length >= TRIM_MIN) {
      var head = words.slice(0, -1);
      second.push(head.concat(last.slice(0, -1)).join(' '));
      second.push(head.concat(last.slice(0, -2)).join(' '));
    }
    return [stage(first), stage(second)];
  }

  // ─────────────────────────────────────────────────────────────
  //  Умный поиск в источнике TMDB
  // ─────────────────────────────────────────────────────────────

  function countResults(lines) {
    var count = 0;
    (lines || []).forEach(function (line) { count += (line.results || []).length; });
    return count;
  }

  function lineKey(line) {
    return line.type || line.title || '';
  }

  // Результаты вариантов — после основных, без повторов
  function merge(primary, extra) {
    var lines = (primary || []).slice();
    var seen = {};
    lines.forEach(function (line) {
      (line.results || []).forEach(function (item) { seen[lineKey(line) + ':' + item.id] = true; });
    });
    (extra || []).forEach(function (line) {
      var key = lineKey(line);
      var fresh = (line.results || []).filter(function (item) {
        var id = key + ':' + item.id;
        if (seen[id]) return false;
        seen[id] = true;
        return true;
      });
      if (!fresh.length) return;
      var target = lines.filter(function (own) { return lineKey(own) === key; })[0];
      if (target) {
        target.results = target.results.concat(fresh);
        target.total_results = (target.total_results || 0) + fresh.length;
      } else {
        var copy = $.extend({}, line);
        copy.results = fresh;
        lines.push(copy);
      }
    });
    return lines;
  }

  function decodeQuery(params) {
    try {
      return decodeURIComponent(params.query || '');
    } catch (e) {
      return params.query || '';
    }
  }

  function wrapTmdb(source) {
    if (source.smart_search_wrapped) return;
    source.smart_search_wrapped = true;
    var original = source.search;

    source.search = function (params, oncomplete) {
      var self = this;
      var typed = decodeQuery(params).trim();
      var query = normalize(typed);
      var request = $.extend({}, params, { query: encodeURIComponent(typed) });
      var ticket = {};
      source.smart_search_ticket = ticket;

      function searchAll(list, callback) {
        var left = list.length;
        var found = [];
        if (!left) return callback([]);
        list.forEach(function (variant, index) {
          original.call(self, $.extend({}, params, { query: encodeURIComponent(variant) }), function (extra) {
            found[index] = extra || [];
            if (--left === 0) callback(found);
          });
        });
      }

      function mergeAll(lines, found) {
        var merged = lines || [];
        found.forEach(function (extra) { merged = merge(merged, extra); });
        return merged;
      }

      original.call(self, request, function (lines) {
        var stages = variants(query);
        if (!isOn(SETTING.smart) || countResults(lines) >= FEW_RESULTS) return oncomplete(lines);

        searchAll(stages[0], function (firstFound) {
          // Пока варианты искались, пользователь набрал новый запрос — этот ответ уже не нужен
          if (source.smart_search_ticket !== ticket) return;
          var merged = mergeAll(lines, firstFound);
          if (countResults(merged) > countResults(lines) || !stages[1].length) return oncomplete(merged);
          searchAll(stages[1], function (secondFound) {
            if (source.smart_search_ticket !== ticket) return;
            oncomplete(mergeAll(merged, secondFound));
          });
        });
      });
    };
  }

  // ─────────────────────────────────────────────────────────────
  //  Выдача при наборе
  // ─────────────────────────────────────────────────────────────

  function wrapLive(sources) {
    var original = sources.search;
    var timer = null;

    sources.search = function (query, immediately) {
      var self = this;
      clearTimeout(timer);
      var text = String(query || '');
      if (!isOn(SETTING.live) || immediately || !text.trim()) return original.call(self, text, immediately);

      var trimmed = text.trim();
      if (trimmed.length < LIVE_MIN) return original.call(self, text, false);
      while (trimmed.length < LAMPA_MIN) trimmed += ' ';
      timer = setTimeout(function () {
        original.call(self, trimmed, true);
      }, LIVE_DELAY);
    };

    var destroy = sources.destroy;
    sources.destroy = function () {
      clearTimeout(timer);
      return destroy.apply(this, arguments);
    };
  }

  function onSources(event) {
    var sources = event && event.sources;
    if (!sources || sources.smart_search_wrapped) return;
    sources.smart_search_wrapped = true;
    wrapLive(sources);
    sources.listener.follow('create', function (e) {
      if (e && e.source && TMDB_TITLE.test(e.source.title || '')) wrapTmdb(e.source);
    });
  }

  // ─────────────────────────────────────────────────────────────
  //  Настройки и запуск
  // ─────────────────────────────────────────────────────────────

  function addSettings() {
    if (!Lampa.SettingsApi) return;
    Lampa.SettingsApi.addParam({
      component: 'interface',
      param: { name: SETTING.live, type: 'trigger', 'default': true },
      field: { name: 'Поиск при наборе', description: 'Результаты появляются сразу, со второй буквы, а не через 2,5 секунды' }
    });
    Lampa.SettingsApi.addParam({
      component: 'interface',
      param: { name: SETTING.smart, type: 'trigger', 'default': true },
      field: { name: 'Умный поиск', description: 'Находить фильмы с другим окончанием слова, опечаткой в конце или в другой раскладке' }
    });
  }

  function start() {
    addSettings();
    Lampa.Search.listener.follow('sources', onSources);
  }

  if (window.appready) start();
  else {
    Lampa.Listener.follow('app', function (e) {
      if (e.type === 'ready') start();
    });
  }
})();
