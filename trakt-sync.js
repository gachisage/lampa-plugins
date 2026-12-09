/*
 * Trakt Sync — отметки просмотра из Trakt на каждом устройстве (Lampa + TraktTV).
 *
 * TraktTV отправляет в Trakt всё, что вы смотрите, но обратно в Лампу ничего не возвращает:
 * отметки «просмотрено» и полоски прогресса живут только на том устройстве, где смотрели,
 * и пропадают при очистке данных. Этот плагин забирает из Trakt:
 *   • просмотренные фильмы и серии — серия или фильм отмечаются просмотренными;
 *   • недосмотренное — полоска прогресса и место, с которого продолжить.
 *
 * Синхронизация идёт при запуске, каждые 10 минут и при возвращении в приложение.
 * Сначала спрашивается /sync/last_activities: если в Trakt ничего не менялось, списки не качаются.
 * Отметки пишутся прямо в хранилище тайм-кодов (как это делает синхронизация CUB),
 * без события update: иначе TraktTV принял бы их за новый просмотр и отправил обратно в Trakt.
 * Если просмотр удалили из истории Trakt, отметка, поставленная плагином, тоже убирается.
 * Отметки, поставленные в самой Лампе, плагин не трогает.
 *
 * В Trakt плагин ничего не пишет — только читает.
 * Требуется установленный и авторизованный TraktTV.js — токен берётся из Lampa.Storage('trakt_token').
 * Код написан на ES5, чтобы работать на старых WebView телевизоров.
 */
(function () {
  'use strict';

  if (window.trakt_sync_loaded) return;
  window.trakt_sync_loaded = true;

  // В браузере на ПК прямые запросы к Trakt режет CORS — идём через тот же прокси, что и TraktTV
  var PROXY_BASE = 'https://apx.lme.isroot.in/trakt';
  var DIRECT_BASE = 'https://api.trakt.tv';
  var DEFAULT_CLIENT_ID = 'da2f995ec6a243546438f011272eb0a6f457048473527e4ee35b633100175f35';
  var REQUEST_TIMEOUT = 20000;

  var COMPONENT = 'trakt_sync';
  var SETTING = {
    enabled: 'trakt_sync_enabled',
    progress: 'trakt_sync_progress'
  };
  var KEY = {
    state: 'trakt_sync_state',
    titles: 'trakt_sync_titles',
    marks: 'trakt_sync_marks'
  };

  var START_DELAY = 8000;
  var INTERVAL = 10 * 60 * 1000;
  var RESUME_GAP = 2 * 60 * 1000;
  var WATCHED_PERCENT = 100;
  // Lampa сама считает просмотренным от 90%: такую отметку не перезаписываем
  var LOCAL_WATCHED_PERCENT = 90;
  var PROGRESS_MIN = 2;
  var PROGRESS_MAX = 90;
  var TITLES_LIMIT = 3000;

  var ICON = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4' +
    'M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/></svg>';

  var running = false;
  var lastRun = 0;
  var syncButton = null;

  // ─────────────────────────────────────────────────────────────
  //  Общее
  // ─────────────────────────────────────────────────────────────

  function isOn(name) {
    var value = Lampa.Storage.get(name, 'true');
    return value === true || value === 'true';
  }

  function token() {
    return Lampa.Storage.get('trakt_token', '') || '';
  }

  function notify(text) {
    if (Lampa.Noty && typeof Lampa.Noty.show === 'function') Lampa.Noty.show(text);
  }

  function readObject(key) {
    var value = Lampa.Storage.get(key, '{}');
    return value && typeof value === 'object' ? value : {};
  }

  function stamp(date) {
    var time = Date.parse(date || '');
    return isNaN(time) ? 0 : time;
  }

  function timelineFile() {
    return typeof Lampa.Timeline.filename === 'function' ? Lampa.Timeline.filename() : 'file_view';
  }

  // ─────────────────────────────────────────────────────────────
  //  Trakt
  // ─────────────────────────────────────────────────────────────

  var corsFree = (function detectCorsFree() {
    try {
      var protocol = (window.location.protocol || '').toLowerCase();
      if (protocol === 'file:' || protocol === 'widget:' || protocol === 'local:') return true;
      if (/LampaApp|Tizen|WebOS|SmartTV/i.test(navigator.userAgent || '')) return true;
    } catch (e) { /* считаем, что CORS есть */ }
    return false;
  })();

  function clientId() {
    var id = '';
    try {
      id = Lampa.Storage.field('trakt_client_id') || '';
    } catch (e) { /* поле не зарегистрировано */ }
    return String(id || '').trim() || DEFAULT_CLIENT_ID;
  }

  function traktGet(path, onSuccess, onError) {
    function attempt(direct) {
      var headers = {
        'Content-Type': 'application/json',
        'trakt-api-version': '2',
        'x-requested-with': 'lme-plugins',
        'Authorization': 'Bearer ' + token()
      };
      if (direct) headers['trakt-api-key'] = clientId();

      $.ajax({
        url: (direct ? DIRECT_BASE : PROXY_BASE) + path,
        type: 'GET',
        headers: headers,
        dataType: 'json',
        timeout: REQUEST_TIMEOUT,
        success: onSuccess,
        error: function (xhr) {
          if (direct && (!xhr || xhr.status === 0)) {
            corsFree = false;
            attempt(false);
            return;
          }
          onError(xhr ? xhr.status : 0);
        }
      });
    }
    attempt(corsFree);
  }

  // Несколько запросов параллельно; done(results) или fail(status) при первой ошибке
  function traktAll(paths, done, fail) {
    var results = [];
    var left = paths.length;
    var failed = false;
    if (!left) return done(results);
    paths.forEach(function (path, index) {
      traktGet(path, function (data) {
        if (failed) return;
        results[index] = data;
        if (--left === 0) done(results);
      }, function (status) {
        if (failed) return;
        failed = true;
        fail(status);
      });
    });
  }

  function activitySignature(activities) {
    var a = activities || {};
    var episodes = a.episodes || {};
    var movies = a.movies || {};
    return [
      timelineFile(),
      isOn(SETTING.progress) ? 'p' : '',
      episodes.watched_at, movies.watched_at,
      episodes.paused_at, movies.paused_at
    ].join('|');
  }

  // ─────────────────────────────────────────────────────────────
  //  Оригинальные названия: из них Лампа считает хеш тайм-кода
  // ─────────────────────────────────────────────────────────────

  function titleKey(kind, tmdb) {
    return kind + '_' + tmdb;
  }

  // В коротких списках Trakt есть только английское название: берём его, лишь если список полный
  // и оригинального названия нет совсем
  function rememberTitles(titles, kind, list, full) {
    (list || []).forEach(function (row) {
      var media = row && (kind === 'tv' ? row.show : row.movie);
      if (!media || !media.ids || !media.ids.tmdb) return;
      var title = media.original_title || (full ? media.title : '');
      if (title) titles[titleKey(kind, media.ids.tmdb)] = title;
    });
  }

  function missingTitles(titles, kind, list) {
    return (list || []).some(function (row) {
      var media = row && (kind === 'tv' ? row.show : row.movie);
      return media && media.ids && media.ids.tmdb && !titles[titleKey(kind, media.ids.tmdb)];
    });
  }

  function saveTitles(titles) {
    var keys = Object.keys(titles);
    if (keys.length > TITLES_LIMIT) {
      keys.slice(0, keys.length - TITLES_LIMIT).forEach(function (key) { delete titles[key]; });
    }
    Lampa.Storage.set(KEY.titles, titles);
  }

  // ─────────────────────────────────────────────────────────────
  //  Отметки
  // ─────────────────────────────────────────────────────────────

  function cardLink(kind, tmdb, title, season, episode) {
    if (typeof Lampa.Timeline.link !== 'function') return null;
    var card = { id: tmdb, source: 'tmdb' };
    if (kind === 'tv') card.original_name = title;
    else card.original_title = title;
    return Lampa.Timeline.link(card, season, episode);
  }

  function episodeHash(title, season, episode) {
    return Lampa.Utils.hash([season, season > 10 ? ':' : '', episode, title].join(''));
  }

  function makeEntry(kind, tmdb, title, season, episode) {
    var entry = {
      hash: kind === 'tv' ? episodeHash(title, season, episode) : Lampa.Utils.hash(title),
      link: cardLink(kind, tmdb, title, season, episode)
    };
    return entry;
  }

  // Самая свежая запись на каждый хеш: просмотр или недосмотренное
  function addEntry(map, entry) {
    var current = map[entry.hash];
    if (!current || current.stamp < entry.stamp) map[entry.hash] = entry;
  }

  function collectWatched(map, titles, movies, shows) {
    (movies || []).forEach(function (row) {
      var tmdb = row.movie && row.movie.ids && row.movie.ids.tmdb;
      var title = tmdb && titles[titleKey('movie', tmdb)];
      if (!title) return;
      var entry = makeEntry('movie', tmdb, title);
      entry.percent = WATCHED_PERCENT;
      entry.stamp = stamp(row.last_watched_at);
      addEntry(map, entry);
    });

    (shows || []).forEach(function (row) {
      var tmdb = row.show && row.show.ids && row.show.ids.tmdb;
      var title = tmdb && titles[titleKey('tv', tmdb)];
      if (!title) return;
      (row.seasons || []).forEach(function (season) {
        if (!season || !season.number) return;
        (season.episodes || []).forEach(function (episode) {
          if (!episode || !episode.number) return;
          var entry = makeEntry('tv', tmdb, title, season.number, episode.number);
          entry.percent = WATCHED_PERCENT;
          entry.stamp = stamp(episode.last_watched_at || row.last_watched_at);
          addEntry(map, entry);
        });
      });
    });
  }

  function collectProgress(map, titles, playback) {
    (playback || []).forEach(function (item) {
      var percent = Math.round(parseFloat(item.progress) || 0);
      if (percent < PROGRESS_MIN || percent >= PROGRESS_MAX) return;

      var entry;
      var runtime;
      if (item.type === 'movie' && item.movie && item.movie.ids && item.movie.ids.tmdb) {
        var movieTitle = item.movie.original_title || item.movie.title;
        if (!movieTitle) return;
        titles[titleKey('movie', item.movie.ids.tmdb)] = movieTitle;
        entry = makeEntry('movie', item.movie.ids.tmdb, movieTitle);
        runtime = item.movie.runtime;
      } else if (item.type === 'episode' && item.show && item.episode && item.show.ids && item.show.ids.tmdb) {
        var showTitle = item.show.original_title || item.show.title;
        if (!showTitle || !item.episode.season || !item.episode.number) return;
        titles[titleKey('tv', item.show.ids.tmdb)] = showTitle;
        entry = makeEntry('tv', item.show.ids.tmdb, showTitle, item.episode.season, item.episode.number);
        runtime = item.episode.runtime || item.show.runtime;
      } else return;

      entry.percent = percent;
      entry.runtime = (parseInt(runtime, 10) || 0) * 60;
      entry.stamp = stamp(item.paused_at);
      addEntry(map, entry);
    });
  }

  function record(entry, local) {
    var road = {
      percent: entry.percent,
      time: 0,
      duration: 0,
      profile: local && local.profile || 0,
      updated: entry.stamp
    };
    // Для недосмотренного — место продолжения: по длительности файла, если она уже известна
    if (entry.percent < WATCHED_PERCENT) {
      road.duration = Math.round(local && local.duration || entry.runtime || 0);
      road.time = Math.round(road.duration * entry.percent / 100);
    }
    if (entry.link) {
      road.card = entry.link.card;
      if (typeof entry.link.season !== 'undefined') road.season = entry.link.season;
      if (typeof entry.link.episode !== 'undefined') road.episode = entry.link.episode;
    }
    return road;
  }

  function shouldWrite(entry, local) {
    if (!local) return true;
    if ((local.updated || 0) > entry.stamp) return false;
    if (entry.percent === WATCHED_PERCENT) return (local.percent || 0) < LOCAL_WATCHED_PERCENT;
    return (local.percent || 0) !== entry.percent;
  }

  function applyEntries(map) {
    var file = timelineFile();
    var viewed = Lampa.Storage.get(file, '{}');
    if (!viewed || typeof viewed !== 'object') viewed = {};
    var marks = readObject(KEY.marks);
    var nextMarks = {};
    var stats = { added: 0, removed: 0 };

    Object.keys(map).forEach(function (hash) {
      var entry = map[hash];
      var local = viewed[hash];
      if (typeof local === 'number') local = { percent: local };
      var ours = local && marks[hash] && local.updated === marks[hash];

      if (shouldWrite(entry, local)) {
        viewed[hash] = record(entry, local);
        nextMarks[hash] = entry.stamp;
        stats.added++;
      } else if (ours) nextMarks[hash] = marks[hash];
    });

    // Просмотр удалили из Trakt — убираем и нашу отметку, если её с тех пор не меняли
    Object.keys(marks).forEach(function (hash) {
      if (map[hash]) return;
      var local = viewed[hash];
      if (local && typeof local === 'object' && local.updated === marks[hash]) {
        delete viewed[hash];
        stats.removed++;
      }
    });

    if (stats.added || stats.removed) {
      Lampa.Storage.set(file, viewed);
      Lampa.Timeline.read();
    }
    Lampa.Storage.set(KEY.marks, nextMarks);
    return stats;
  }

  // Отметки плагина пропали из тайм-кодов (очистили данные, сменили профиль) — нужна полная синхронизация
  function marksLost() {
    var marks = readObject(KEY.marks);
    var hashes = Object.keys(marks);
    if (!hashes.length) return false;
    var viewed = Lampa.Storage.get(timelineFile(), '{}');
    if (!viewed || typeof viewed !== 'object') return true;
    return hashes.slice(0, 20).some(function (hash) { return !viewed[hash]; });
  }

  function removeAllMarks() {
    var file = timelineFile();
    var viewed = Lampa.Storage.get(file, '{}');
    var marks = readObject(KEY.marks);
    var removed = 0;
    if (viewed && typeof viewed === 'object') {
      Object.keys(marks).forEach(function (hash) {
        var local = viewed[hash];
        if (local && typeof local === 'object' && local.updated === marks[hash]) {
          delete viewed[hash];
          removed++;
        }
      });
      if (removed) {
        Lampa.Storage.set(file, viewed);
        Lampa.Timeline.read();
      }
    }
    Lampa.Storage.set(KEY.marks, {});
    Lampa.Storage.set(KEY.state, {});
    return removed;
  }

  // ─────────────────────────────────────────────────────────────
  //  Синхронизация
  // ─────────────────────────────────────────────────────────────

  function finish(callback, result) {
    running = false;
    updateButton();
    if (callback) callback(result);
  }

  function loadLists(callback) {
    var withProgress = isOn(SETTING.progress);
    var titles = readObject(KEY.titles);
    var paths = ['/sync/watched/movies', '/sync/watched/shows'];
    if (withProgress) paths.push('/sync/playback?extended=full');

    traktAll(paths, function (lists) {
      var movies = lists[0] || [];
      var shows = lists[1] || [];
      rememberTitles(titles, 'movie', movies, false);
      rememberTitles(titles, 'tv', shows, false);

      // Названий новых тайтлов ещё нет — один раз берём списки с полной информацией
      var extra = [];
      if (missingTitles(titles, 'movie', movies)) extra.push('/sync/watched/movies?extended=full');
      if (missingTitles(titles, 'tv', shows)) extra.push('/sync/watched/shows?extended=full');

      traktAll(extra, function (full) {
        full.forEach(function (list, index) {
          rememberTitles(titles, extra[index].indexOf('/shows') > 0 ? 'tv' : 'movie', list, true);
        });
        var map = {};
        collectWatched(map, titles, movies, shows);
        if (withProgress) collectProgress(map, titles, lists[2]);
        saveTitles(titles);
        callback(null, map);
      }, function (status) { callback(status); });
    }, function (status) { callback(status); });
  }

  function sync(force, callback) {
    if (running) return callback && callback({ status: 'busy' });
    if (!isOn(SETTING.enabled) && !force) return callback && callback({ status: 'off' });
    if (!token()) return callback && callback({ status: 'no_token' });

    running = true;
    lastRun = Date.now();
    updateButton();

    traktGet('/sync/last_activities', function (activities) {
      var signature = activitySignature(activities);
      var state = readObject(KEY.state);
      if (!force && state.signature === signature && !marksLost()) {
        state.time = Date.now();
        Lampa.Storage.set(KEY.state, state);
        return finish(callback, { status: 'same' });
      }

      loadLists(function (error, map) {
        if (error) return finish(callback, { status: 'error', code: error });
        var stats = applyEntries(map);
        Lampa.Storage.set(KEY.state, {
          signature: signature,
          time: Date.now(),
          total: Object.keys(map).length
        });
        finish(callback, { status: 'done', added: stats.added, removed: stats.removed, total: Object.keys(map).length });
      });
    }, function (status) {
      finish(callback, { status: 'error', code: status });
    });
  }

  function autoSync() {
    sync(false, null);
  }

  function onVisible() {
    if (document.hidden) return;
    if (Date.now() - lastRun > RESUME_GAP) autoSync();
  }

  // ─────────────────────────────────────────────────────────────
  //  Настройки
  // ─────────────────────────────────────────────────────────────

  function pad(value) {
    return value < 10 ? '0' + value : '' + value;
  }

  function lastSyncText() {
    if (running) return 'Синхронизация…';
    if (!token()) return 'Сначала войдите в Trakt в настройках TraktTV';
    var state = readObject(KEY.state);
    if (!state.time) return 'Ещё не выполнялась';
    var date = new Date(state.time);
    return 'Последняя: ' + pad(date.getDate()) + '.' + pad(date.getMonth() + 1) + ' в ' +
      pad(date.getHours()) + ':' + pad(date.getMinutes()) +
      (state.total ? ', отметок в Trakt: ' + state.total : '');
  }

  function updateButton() {
    if (syncButton) syncButton.find('.settings-param__descr').text(lastSyncText());
  }

  function resultText(result) {
    if (result.status === 'no_token') return 'Trakt: сначала войдите в аккаунт в настройках TraktTV';
    if (result.status === 'busy') return 'Trakt: синхронизация уже идёт';
    if (result.status === 'error') return 'Trakt: не удалось связаться с сервером' + (result.code ? ' (' + result.code + ')' : '');
    if (!result.added && !result.removed) return 'Trakt: всё уже совпадает';
    var parts = [];
    if (result.added) parts.push('добавлено отметок: ' + result.added);
    if (result.removed) parts.push('убрано: ' + result.removed);
    return 'Trakt: ' + parts.join(', ');
  }

  function addSettings() {
    if (!Lampa.SettingsApi) return;

    Lampa.SettingsApi.addComponent({ component: COMPONENT, name: 'Синхронизация Trakt', icon: ICON });

    Lampa.SettingsApi.addParam({
      component: COMPONENT,
      param: { name: SETTING.enabled, type: 'trigger', 'default': true },
      field: { name: 'Синхронизировать просмотры', description: 'Отметки «просмотрено» из Trakt на этом устройстве: при запуске и каждые 10 минут' },
      onChange: function () { if (isOn(SETTING.enabled)) autoSync(); }
    });

    Lampa.SettingsApi.addParam({
      component: COMPONENT,
      param: { name: SETTING.progress, type: 'trigger', 'default': true },
      field: { name: 'Недосмотренное', description: 'Полоска прогресса и место, где остановились на другом устройстве' }
    });

    Lampa.SettingsApi.addParam({
      component: COMPONENT,
      param: { name: 'trakt_sync_now', type: 'button' },
      field: { name: 'Синхронизировать сейчас', description: lastSyncText() },
      onRender: function (item) {
        syncButton = item;
        updateButton();
      },
      onChange: function () {
        notify('Trakt: синхронизация…');
        sync(true, function (result) { notify(resultText(result)); });
      }
    });

    Lampa.SettingsApi.addParam({
      component: COMPONENT,
      param: { name: 'trakt_sync_clear', type: 'button' },
      field: { name: 'Убрать отметки из Trakt', description: 'Удалить с этого устройства отметки, поставленные синхронизацией. Свои отметки Лампы останутся' },
      onChange: function () {
        var removed = removeAllMarks();
        updateButton();
        notify('Убрано отметок: ' + removed);
      }
    });
  }

  // ─────────────────────────────────────────────────────────────
  //  Запуск
  // ─────────────────────────────────────────────────────────────

  function start() {
    addSettings();
    setTimeout(autoSync, START_DELAY);
    setInterval(autoSync, INTERVAL);
    document.addEventListener('visibilitychange', onVisible);
  }

  if (window.appready) start();
  else {
    Lampa.Listener.follow('app', function (e) {
      if (e.type === 'ready') start();
    });
  }
})();
