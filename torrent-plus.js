/*
 * Torrent+ — удобный список торрентов (Lampa).
 *
 * Что добавляет:
 *   1. Сортировка «Лучшие»: сверху раздачи с лучшим качеством, которые быстро качаются.
 *      Учитывается разрешение, число раздающих и битрейт (слишком тяжёлый поток
 *      по торренту тормозит, поэтому огромные ремуксы опускаются ниже).
 *      Экранки (CAM, TS) — в самом конце.
 *   2. Метки на каждой раздаче: качество (4K, 1080p, 720p, SD, экранка), HDR / Dolby Vision,
 *      скорость (быстро / средне / медленно), «Тяжёлый поток» и «Лучший выбор» у первой.
 *   3. Настройка «Сначала лучшие» (Настройки → Парсер): список всегда открывается
 *      с сортировкой «Лучшие». Другую сортировку можно выбрать в списке как обычно.
 *
 * Работает с любым парсером Jackett / Prowlarr / TorrServer. Нужен настроенный парсер и TorrServer.
 * Код написан на ES5, чтобы работать на старых WebView телевизоров.
 */
(function () {
  'use strict';

  if (window.torrent_plus_loaded) return;
  window.torrent_plus_loaded = true;

  var SORT_KEY = 'tplus_best';
  var SORT_TITLE = 'Лучшие (качество и скорость)';
  var SORT_LABEL = 'Лучшие';
  var SETTING_BEST_FIRST = 'torrent_plus_best_first';

  var QUALITY = {
    uhd: { points: 40, label: '4K', css: 'uhd' },
    fhd: { points: 30, label: '1080p', css: 'fhd' },
    hd: { points: 18, label: '720p', css: 'hd' },
    sd: { points: 6, label: 'SD', css: 'sd' },
    cam: { points: -30, label: 'Экранка', css: 'cam' },
    unknown: { points: 10, label: '', css: '' }
  };

  // Сиды дают до 30 очков по логарифму: 10 сидов ≈ 10, 100 ≈ 20, 1000 ≈ 30
  var SPEED_MAX_POINTS = 30;
  var SPEED_FAST = 50;
  var SPEED_MEDIUM = 10;
  var FEW_SEEDS = 3;
  var FEW_SEEDS_PENALTY = 20;
  var NO_SEEDS_PENALTY = 40;

  // Выше этого битрейта поток по торренту часто не успевает подгружаться
  var HEAVY_MBPS = 45;
  var VERY_HEAVY_MBPS = 80;
  var HEAVY_PENALTY = 8;
  var VERY_HEAVY_PENALTY = 15;
  // Только Dolby Vision без HDR10 в браузере и на многих ТВ показывает зелёно-фиолетовую картинку
  var DV_ONLY_PENALTY = 5;

  var CAM_RE = /\b(camrip|cam|hdcam|telesync|hdts|ts-?rip|telecine|tc-?rip)\b|экранк/i;
  var UHD_RE = /\b(2160p|4k|uhd)\b/i;
  var FHD_RE = /\b1080[pi]\b/i;
  var HD_RE = /\b720p\b/i;
  var DV_RE = /dolby\s*vision|\bdv\b|\bdovi\b/i;
  var HDR_RE = /\bhdr(10\+?)?\b/i;
  var HDR10_RE = /\bhdr(10)?\b/i;

  var lastRuntime = 0;

  function isOn(name, defaultValue) {
    var value = Lampa.Storage.get(name, defaultValue ? 'true' : 'false');
    return value === true || value === 'true';
  }

  // ─────────────────────────────────────────────────────────────
  //  Разбор раздачи
  // ─────────────────────────────────────────────────────────────

  function videoStream(element) {
    var streams = element.ffprobe;
    if (!streams || !streams.length) return null;
    for (var i = 0; i < streams.length; i++) {
      if (streams[i].codec_type === 'video') return streams[i];
    }
    return null;
  }

  function qualityByWidth(width) {
    // Ширина надёжнее высоты: у широкоэкранного 1080p кадр 1920×800
    if (width >= 3200) return 'uhd';
    if (width >= 1800) return 'fhd';
    if (width >= 1200) return 'hd';
    return 'sd';
  }

  function qualityOf(element) {
    var title = element.Title || '';
    if (CAM_RE.test(title)) return 'cam';

    var stream = videoStream(element);
    if (stream && stream.width) return qualityByWidth(stream.width);

    var info = element.info && parseInt(element.info.quality, 10);
    if (info >= 2160) return 'uhd';
    if (info >= 1080) return 'fhd';
    if (info >= 720) return 'hd';

    if (UHD_RE.test(title)) return 'uhd';
    if (FHD_RE.test(title)) return 'fhd';
    if (HD_RE.test(title)) return 'hd';
    if (info > 0) return 'sd';
    return 'unknown';
  }

  function hdrOf(element) {
    var title = element.Title || '';
    var dv = DV_RE.test(title);
    var hdr = HDR_RE.test(title) || (element.info && element.info.videotype === 'hdr');
    if (dv && !HDR10_RE.test(title)) return 'dv-only';
    if (dv) return 'dv';
    return hdr ? 'hdr' : '';
  }

  function mbps(element) {
    var size = parseFloat(element.Size);
    if (!(size > 0) || !(lastRuntime > 0)) return 0;
    return size * 8 / (lastRuntime * 60) / 1e6;
  }

  function seedsOf(element) {
    return parseInt(element.Seeders, 10) || 0;
  }

  function speedPoints(seeds) {
    var points = Math.min(SPEED_MAX_POINTS, 10 * Math.log(seeds + 1) / Math.LN10);
    if (seeds === 0) points -= NO_SEEDS_PENALTY;
    else if (seeds < FEW_SEEDS) points -= FEW_SEEDS_PENALTY;
    return points;
  }

  function analyze(element) {
    var quality = qualityOf(element);
    var hdr = hdrOf(element);
    var rate = mbps(element);
    var heavy = rate > VERY_HEAVY_MBPS ? 2 : rate > HEAVY_MBPS ? 1 : 0;

    var score = QUALITY[quality].points + speedPoints(seedsOf(element));
    if (heavy === 2) score -= VERY_HEAVY_PENALTY;
    else if (heavy === 1) score -= HEAVY_PENALTY;
    if (hdr === 'dv-only') score -= DV_ONLY_PENALTY;

    element.tplus = { quality: quality, hdr: hdr, heavy: heavy, top: false };
    element[SORT_KEY] = Math.round(score * 100) / 100;
  }

  function scoreResults(data, params) {
    var movie = params && params.movie;
    // У сериалов размер раздачи — на много серий, битрейт по нему не посчитать
    lastRuntime = movie && !movie.number_of_seasons ? parseInt(movie.runtime, 10) || 0 : 0;

    var results = data && data.Results;
    if (!results || !results.length) return;

    var best = null;
    results.forEach(function (element) {
      analyze(element);
      if (!best || element[SORT_KEY] > best[SORT_KEY]) best = element;
    });
    if (best && best.tplus.quality !== 'cam' && seedsOf(best) >= FEW_SEEDS) best.tplus.top = true;
  }

  // ─────────────────────────────────────────────────────────────
  //  Подключение к Лампе
  // ─────────────────────────────────────────────────────────────

  function patchParser() {
    var original = Lampa.Parser.get;
    Lampa.Parser.get = function (params, oncomplete, onerror) {
      if (params && !params.from_search && isOn(SETTING_BEST_FIRST, true)) {
        Lampa.Storage.set('torrents_sort', SORT_KEY);
      }
      return original.call(this, params, function (data) {
        scoreResults(data, params);
        oncomplete.apply(this, arguments);
      }, onerror);
    };
  }

  function isTorrentSortMenu(items) {
    if (!items || !items.length) return false;
    var hasSeeders = false;
    var hasTracker = false;
    for (var i = 0; i < items.length; i++) {
      if (items[i].sort === SORT_KEY) return false;
      if (items[i].sort === 'Seeders') hasSeeders = true;
      if (items[i].sort === 'Tracker') hasTracker = true;
    }
    return hasSeeders && hasTracker;
  }

  // Меню сортировки собирает сама Лампа; добавляем в него свой пункт первым
  function patchSelect() {
    var original = Lampa.Select.show;
    Lampa.Select.show = function (params) {
      if (params && isTorrentSortMenu(params.items)) {
        var ours = Lampa.Storage.get('torrents_sort', 'popular') === SORT_KEY;
        if (ours) {
          params.items.forEach(function (item) {
            item.selected = false;
          });
        }
        params.items.unshift({ title: SORT_TITLE, sort: SORT_KEY, selected: ours });
      }
      return original.apply(this, arguments);
    };
  }

  function sortLabel(item) {
    if (Lampa.Storage.get('torrents_sort', 'popular') !== SORT_KEY) return;
    var page = item.closest('.activity');
    var label = (page.length ? page : $('body')).find('.filter--sort > div');
    if (label.length && label.text() !== SORT_LABEL) label.text(SORT_LABEL).removeClass('hide');
  }

  // ─────────────────────────────────────────────────────────────
  //  Метки на раздачах
  // ─────────────────────────────────────────────────────────────

  function badge(text, css) {
    return $('<div class="tplus-badge tplus-badge--' + css + '"></div>').text(text);
  }

  function speedBadge(seeds) {
    if (seeds >= SPEED_FAST) return badge('Быстро', 'fast');
    if (seeds >= SPEED_MEDIUM) return badge('Средне', 'medium');
    return badge('Медленно', 'slow');
  }

  function renderBadges(element, item) {
    if (!element.tplus || item.find('.tplus-badges').length) return;
    var info = element.tplus;
    var row = $('<div class="tplus-badges"></div>');

    if (info.top) row.append(badge('★ Лучший выбор', 'top'));
    var quality = QUALITY[info.quality];
    if (quality.label) row.append(badge(quality.label, quality.css));
    if (info.hdr === 'dv' || info.hdr === 'dv-only') row.append(badge('Dolby Vision', 'hdr'));
    else if (info.hdr === 'hdr') row.append(badge('HDR', 'hdr'));
    row.append(speedBadge(seedsOf(element)));
    if (info.heavy) row.append(badge('Тяжёлый поток', 'heavy'));

    item.prepend(row);
  }

  function addStyles() {
    var css =
      '.tplus-badges { display: flex; flex-wrap: wrap; gap: 0.4em; margin-bottom: 0.6em; }' +
      '.tplus-badge { padding: 0.2em 0.55em; border-radius: 0.4em; font-size: 0.85em; font-weight: 600; line-height: 1.3;' +
      ' background: rgba(255,255,255,0.12); color: #fff; }' +
      '.tplus-badge--top { background: #ffd54a; color: #1a1a1a; }' +
      '.tplus-badge--uhd { background: #b388ff; color: #1a1a1a; }' +
      '.tplus-badge--fhd { background: #4caf50; color: #fff; }' +
      '.tplus-badge--hd { background: #2f80ed; color: #fff; }' +
      '.tplus-badge--sd { background: rgba(255,255,255,0.2); }' +
      '.tplus-badge--cam { background: #e53935; color: #fff; }' +
      '.tplus-badge--hdr { background: #ff9800; color: #1a1a1a; }' +
      '.tplus-badge--fast { background: rgba(76,175,80,0.25); color: #8be28f; }' +
      '.tplus-badge--medium { background: rgba(255,193,7,0.22); color: #ffd54a; }' +
      '.tplus-badge--slow { background: rgba(229,57,53,0.22); color: #ff8a80; }' +
      '.tplus-badge--heavy { background: rgba(255,152,0,0.22); color: #ffb74d; }' +
      '.torrent-item.focus .tplus-badge--sd { background: rgba(0,0,0,0.2); color: #000; }';
    $('<style id="torrent-plus-style"></style>').text(css).appendTo('head');
  }

  // ─────────────────────────────────────────────────────────────
  //  Настройки и запуск
  // ─────────────────────────────────────────────────────────────

  function addSettings() {
    if (!Lampa.SettingsApi) return;
    Lampa.SettingsApi.addParam({
      component: 'parser',
      param: { name: SETTING_BEST_FIRST, type: 'trigger', 'default': true },
      field: {
        name: 'Сначала лучшие раздачи',
        description: 'Список торрентов открывается с сортировкой «Лучшие»: высокое качество и много раздающих — сверху'
      }
    });
  }

  function start() {
    addStyles();
    addSettings();
    patchParser();
    patchSelect();

    Lampa.Listener.follow('torrent', function (event) {
      if (event.type !== 'render') return;
      renderBadges(event.element, event.item);
      sortLabel(event.item);
    });
  }

  if (window.appready) start();
  else {
    Lampa.Listener.follow('app', function (event) {
      if (event.type === 'ready') start();
    });
  }
})();
