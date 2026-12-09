/*
 * Fullscreen Key — полноэкранный режим Лампы по клавише F.
 *
 * F включает полноэкранный режим, повторное F — выключает (Esc тоже выходит, как обычно).
 * Работает и в русской раскладке: клавиша определяется по физическому месту (KeyF), а не по букве.
 * Во время ввода текста (поиск, поля настроек) клавиша печатает букву, как обычно.
 * Код на ES5 для старых ТВ.
 */
(function () {
  'use strict';

  if (window.fullscreen_key_loaded) return;
  window.fullscreen_key_loaded = true;

  var KEY_CODE = 'KeyF';
  var KEY_NUMBER = 70;
  var SETTING = 'fullscreen_key_enabled';

  function isOn() {
    var value = Lampa.Storage.get(SETTING, 'true');
    return value === true || value === 'true';
  }

  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function enter() {
    var root = document.documentElement;
    var request = root.requestFullscreen || root.webkitRequestFullscreen;
    if (!request) return;
    var result = request.call(root);
    if (result && typeof result.catch === 'function') result.catch(function () { /* браузер отказал */ });
  }

  function leave() {
    var exit = document.exitFullscreen || document.webkitExitFullscreen;
    if (!exit) return;
    var result = exit.call(document);
    if (result && typeof result.catch === 'function') result.catch(function () { /* уже вышли */ });
  }

  function isTyping(target) {
    if (!target) return false;
    var tag = (target.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || !!target.isContentEditable;
  }

  function isFKey(event) {
    if (event.code) return event.code === KEY_CODE;
    return event.keyCode === KEY_NUMBER;
  }

  function onKeyDown(event) {
    if (!isOn() || !isFKey(event) || event.repeat) return;
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    if (isTyping(event.target) || isTyping(document.activeElement)) return;

    event.preventDefault();
    // Лампа слушает клавиши на window — не даём ей принять F за нажатие пульта
    event.stopImmediatePropagation();
    if (fullscreenElement()) leave();
    else enter();
  }

  function addSettings() {
    if (!Lampa.SettingsApi) return;
    Lampa.SettingsApi.addParam({
      component: 'interface',
      param: { name: SETTING, type: 'trigger', 'default': true },
      field: {
        name: 'Полный экран по клавише F',
        description: 'F — включить и выключить полноэкранный режим (на клавиатуре компьютера)'
      }
    });
  }

  function start() {
    addSettings();
    window.addEventListener('keydown', onKeyDown, true);
  }

  if (window.appready) start();
  else {
    Lampa.Listener.follow('app', function (e) {
      if (e.type === 'ready') start();
    });
  }
})();
