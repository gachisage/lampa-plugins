/*
 * Заставка+ — видеозаставки с животными (Lampa).
 *
 * Что добавляет:
 *   1. Новый тип заставки «Видео с животными»: сцены по 5 минут (время настраивается).
 *      Сцена — это одна тема (Big Cats, Elephants, Wild Horses, Ocean Life и другие),
 *      внутри неё идут разные съёмки этой темы, каждая до конца и без повторов по кругу.
 *      Отдельная сцена Deep Sea — длинные подводные видео Apple Aerial.
 *   2. Раздел «Заставка» в настройках: когда запускать, какие сцены показывать,
 *      случайно, по порядку или одну выбранную, сколько длится сцена, плавность смены,
 *      скорость, часы, название, затемнение, качество.
 *   3. Управление во время заставки: ◀ ▶ — предыдущая и следующая сцена, ▲ — закрепить
 *      сцену (будет показываться всегда), ▼ — скрыть текущий кадр насовсем. Мышью — стрелки по краям.
 *
 * Съёмки — бесплатная библиотека Mixkit (assets.mixkit.co), Deep Sea — Apple Aerial (sylvan.apple.com).
 * Код написан на ES5, чтобы работать на старых WebView телевизоров.
 */
(function () {
  'use strict';

  if (window.screensaver_plus_loaded) return;
  window.screensaver_plus_loaded = true;

  var TYPE = 'plus';
  var COMPONENT = 'screensaver_plus';
  var INSTALLED = 'ssp_installed';
  var MIXKIT = 'https://assets.mixkit.co/videos/';
  var AERIAL_LIST = 'https://raw.githubusercontent.com/OrangeJedi/Aerial/master/videos.json';
  var AERIAL_STORAGE = 'screensaver_aerial_items';
  // В подводных видео Apple есть съёмки одних волн — без животных они в заставку не берутся
  var APPLE_SKIP = /waves/i;
  var APPLE_GENERIC_LABEL = /^undersea$/i;

  var LOAD_TIMEOUT = 20000;
  var MAX_FAILS = 6;
  var RETRY_AFTER = 60000;
  var HINT_TIME = 7000;
  var TOAST_TIME = 3000;
  var LOADING_NOTICE = 1500;
  var TITLE_BRIEF_TIME = 8000;
  var MOUSE_IDLE = 3000;
  var START_DELAY = 300;
  // Следующий кадр начинает грузиться заранее, чтобы смена шла без чёрного экрана
  var PRELOAD_LEAD = 2;
  // Сцена меняется на границе кадров; длинный кадр Apple может задержать смену не больше чем на минуту
  var SCENE_OVERRUN = 60000;
  var MIN_HD_CLIPS = 3;
  var FADE = { fade: 1500, fast: 500, none: 0 };
  var KEY = { left: 37, up: 38, right: 39, down: 40 };

  var SET = {
    mode: 'ssp_mode',
    fixed: 'ssp_fixed',
    hidden: 'ssp_hidden',
    duration: 'ssp_duration',
    transition: 'ssp_transition',
    speed: 'ssp_speed',
    hdOnly: 'ssp_hd_only',
    apple4k: 'ssp_apple_4k',
    clock: 'ssp_clock',
    title: 'ssp_title',
    dim: 'ssp_dim',
    hint: 'ssp_hint',
    keys: 'ssp_keys',
    scenePrefix: 'ssp_scene_'
  };

  var SCENES = [
    { id: 'big_cats', name: 'Big Cats', about: 'львы, гепарды, белые тигры, леопард' },
    { id: 'elephants', name: 'Elephants', about: 'слоны у воды, в саванне, со слонятами' },
    { id: 'savanna', name: 'Savanna', about: 'жирафы, зебры, носороги, страусы' },
    { id: 'horses', name: 'Wild Horses', about: 'табуны на равнинах и в горах' },
    { id: 'ocean', name: 'Ocean Life', about: 'дельфины, акула, рифы, морские львы' },
    { id: 'birds_flight', name: 'Birds in Flight', about: 'орлы, чайки, стаи на закате' },
    { id: 'colorful_birds', name: 'Colorful Birds', about: 'попугаи, фламинго, павлины, совы' },
    { id: 'forest', name: 'Forest & Jungle', about: 'медведи, лиса, обезьяны, хамелеоны' },
    { id: 'pets', name: 'Cats & Dogs', about: 'игривые собаки и кошки' },
    { id: 'deep_sea', name: 'Deep Sea', about: 'длинные подводные съёмки Apple: медузы, тюлени, рыбы', apple: 'underwater' }
  ];

  // id съёмки Mixkit : 1 — есть Full HD, 0 — только 720p : подпись
  var MIXKIT_CLIPS = {
    big_cats: [
      '11054:0:Herd of lions walking',
      '6766:0:White tiger resting and yawning',
      '11146:0:Cheetahs near a water hole',
      '7077:0:White tiger cubs playing in the grass',
      '11174:0:Cheetah hunting on a herd of wildebeest',
      '11400:0:Cheetah resting on the savanna',
      '11335:0:Cheetah walks away from the herd',
      '6821:0:White tiger cub resting on the grass',
      '6736:0:Lion head portrait in the sun',
      '11061:0:Cheetahs hunting in the savanna',
      '11089:0:Two cheetahs stand together and look around',
      '7298:0:Cheetah in the wild',
      '7216:0:Cheetah is yawning',
      '11055:0:Cheetah walks to another cheetah in the savanna',
      '11398:0:Cheetah looking around in the savanna',
      '11340:0:Wild cheetah resting in the shade',
      '11252:0:Two cheetahs around a water hole',
      '6913:0:Cheetah laying in the grass',
      '6834:0:Cheetah in the wild portrait',
      '11243:0:Cheetah resting in the savanna',
      '6820:0:Cheetah resting on the grass',
      '7079:0:Cheetah resting on the ground',
      '11035:0:Male lion walking in the savanna',
      '11096:0:Leopard walking in a green valley',
      '11053:0:Male lions resting on the grass',
      '6746:0:Lion resting in the sun',
      '11049:0:Lions eating from a wildebeest',
      '11027:0:Lioness walking on the savanna',
      '11104:0:Lion couple in the middle of the road',
      '10980:0:Lazy male lion yawning',
      '12718:0:Lion king resting in the jungle',
      '7233:0:Lioness taking a sun bath',
      '11008:0:Lions resting on the savanna',
      '11093:0:Lion cubs playing on the valley',
      '6962:0:Lioness resting in the sun',
      '28399:0:Portrait of a lioness yawning',
      '6760:0:Big lion staring at the horizon',
      '28400:0:Lioness portrait in the wild',
      '26371:0:Lioness resting in the shade',
      '15389:0:Young lioness at a park',
      '11085:0:Lions eating from a wildebeest at wild close up',
      '6918:0:Mountain lion resting on the ground',
      '6803:0:White tiger resting in the woods',
      '7442:0:Lioness laying in the sun',
      '15391:0:Lioness laying in the shade',
      '6899:0:White tiger resting in nature',
      '7065:0:White tiger and her cub laying on the grass',
      '7007:0:White tiger laying in the grass yawns',
      '6823:0:White tiger cub playing with his mother in the grass',
      '7005:0:White tiger climbing rocks at the zoo',
      '28411:0:Portrait of a white tiger',
      '6768:0:White tiger cubs resting in the woods',
      '48412:0:Large white tiger licks lips',
      '48411:0:White tiger sitting in the sun',
      '28412:0:White tiger chilling in the shadow',
      '6976:0:White tiger walking in the snow',
      '6888:0:White tiger laying in the snow',
      '6912:0:White tiger laying at the zoo',
      '6889:0:White tiger and her cub resting on the grass'
    ],
    elephants: [
      '3668:1:Elephants eating seen in detail',
      '3680:1:Elephants eating herbs close to each other',
      '3661:1:Big elephant walking in a meadow',
      '3681:1:Elephant cooling off in a lake',
      '3682:1:Elephants in a river in the savanna',
      '3659:1:Elephant drinking water with its trunk',
      '3667:1:Pair of elephants eating',
      '3662:1:Elephant getting wet with its trunk',
      '3666:1:Elephant seen in detail in the savanna',
      '3660:1:Two elephants on the banks of a river',
      '3665:1:Elephant in profile in detail',
      '3664:1:Elephant carrying something to its mouth',
      '3663:1:Wet elephant in the savanna',
      '16950:0:Elephants in tall grass',
      '16924:0:Elephant eating leaves',
      '3669:1:Young elephant moving its ears',
      '16954:0:Elephants at a watering hole',
      '11077:0:African elephants walking on a dusty ground',
      '11062:0:Herd of African elephants walking on the savanna',
      '3683:1:Elephants walking inside a river',
      '11088:0:Elephant drinking from a lake',
      '11064:0:Elephant walking in the sunset',
      '3658:1:Elephant getting wet in a river in the savanna',
      '10998:0:Herd of African elephants in a pond',
      '11059:0:Herd of elephants grazing in the wild',
      '11258:0:Herd of elephants around a tiny water hole',
      '11018:0:African elephant walking in the wild',
      '7455:0:Elephants enjoying the water',
      '10999:0:Asian elephants with baby elephants',
      '7464:0:Elephant taking a shower',
      '11099:0:Elephants and ostrich around a small waterhole',
      '7269:0:Elephant face closeup',
      '11050:0:Herd of elephants in a green valley',
      '7458:0:Elephants eating at the zoo',
      '11067:0:Herd of elephants in the pond',
      '6785:0:Elephant eating in the woods',
      '11283:0:Closeup of an elephant under the sun',
      '11255:0:Elephant splashes himself with water',
      '7427:0:Elephants eating plants',
      '7192:0:Elephant moving with rhythm',
      '7424:0:Elephant taking a bath',
      '11103:0:Elephant grazing on a misty savanna',
      '16952:0:Elephant grazing in a field'
    ],
    savanna: [
      '4285:1:Camels walking in the desert',
      '14511:0:Giraffes and ostriches in the zoo',
      '11051:0:Herd of ostrich running on a dry savanna',
      '11165:0:Giraffe and a herd of zebras scare up on',
      '11281:0:Closeup of a hippo sleeping in a swamp',
      '16936:0:Safari animals in the wild',
      '17948:0:Zebras grazing in a green meadow',
      '11363:0:Giraffe drinking from a pond',
      '48817:0:Majestic giraffe with its tongue out chewing leaves high',
      '16967:0:Giraffe grazing in the sun',
      '11343:0:Mother and baby giraffe walking on the savanna',
      '16001:0:Zebras grazing in the meadow',
      '44905:0:Rhino eating tall grass on the plains of africa',
      '16938:0:Zebras walking across dry grass',
      '16953:0:Hippo sleeping near a pond',
      '32696:0:Rhinoceros searching for water in the desert',
      '48885:0:Rhino foraging for food in a safari',
      '32698:0:Zebras standing in the desert sun',
      '4112:1:Giraffe eating',
      '11356:0:Baby giraffe eats from a tree on the savanna',
      '16966:0:Warthog digging for food',
      '11357:0:African ground squirrel eating grass',
      '4486:1:Standing zebra',
      '11360:0:Herd of giraffe around a pond',
      '22561:0:Giraffe looking around',
      '11350:0:Mother and a baby giraffe walk on a dry savanna',
      '32689:0:Giraffe walking in the desert',
      '11349:0:Giraffe eats from a tree on the savanna',
      '11341:0:Mother and baby giraffe around a bush on a dry',
      '11352:0:Giraffe bending down to drink at the pond',
      '11063:0:Two giraffes on the savanna',
      '32690:0:Tilt shot of the neck and head of a giraffe',
      '6900:0:Giraffe in natural environment',
      '11368:0:Little giraffe looking for food',
      '11361:0:Giraffes looking for food in the savanna',
      '25876:0:Giraffe looking around at a zoo',
      '6916:0:Two giraffes in the wild',
      '11326:0:Herd of zebras on a dry savanna',
      '11235:0:Mother and baby zebra on a green valley',
      '32684:0:Zebras sunbathing in the desert',
      '11234:0:Mother and baby zebra on a dry savanna',
      '11216:0:Herd of zebras on a hot day at savanna',
      '11233:0:Herd of zebras grazing under the sun',
      '11215:0:Herd of zebras grazing in the savanna',
      '11220:0:Zebras grazing in the field',
      '6991:0:Pair of zebras looking at the distance',
      '11227:0:Zebras grazing in the savanna',
      '14333:0:Young zebras in the zoo',
      '17955:0:Zebra lying on the grass',
      '11223:0:Group of zebras eating in the savanna',
      '11157:0:Zebras with sun shining over the savanna',
      '25874:0:Zebras together in a zoo'
    ],
    horses: [
      '1157:1:White horse chewing',
      '9840:0:Horses scratching each other',
      '14899:0:Feet of horses running on a dirt road',
      '37033:0:Wild horses running across the meadow in the mountains',
      '35202:0:Wild horses drinking water in a lake',
      '10055:0:Pack of wild horses running on a green plain',
      '48634:0:Aerial view of a herd of wild horses running across',
      '15829:0:Tibetan horses running across tundra in Himalayan landscape',
      '17789:0:Brown horse on a wildflower meadow',
      '36969:0:Wild horses running in a meadow near the mountains',
      '10145:0:Wild horses running in a rocky valley',
      '45839:0:Close up of a horses legs as they walk around',
      '14898:0:Horse race on a dirt road',
      '36839:0:Horses galloping on the meadow',
      '10003:0:Wild horses running in the plain',
      '10113:0:Horses grazing in the plain',
      '10047:0:Two wild horses in the valley',
      '7062:0:Horse with his colt in the meadow',
      '18221:0:Two horses behind the fence',
      '17859:0:Horse grazing in a mountain meadow',
      '14912:0:Brown horse grazing in a meadow',
      '11952:0:Horse racing around a pen'
    ],
    ocean: [
      '44974:0:Brightly coloured tropical fish swims up close to camera',
      '1043:1:Hermit crab walking on the sand',
      '44868:0:Beautiful coral reef with exotic reef fish',
      '45404:0:Beautiful white jellyfish floating through dark ocean waters',
      '44869:0:Coral reef in the Red Sea with Moorish idol fish',
      '7255:0:Clown fish and sea anemone in the reef',
      '30225:0:Seahorses in a marine aquarium fish tank close up',
      '22303:0:Sea horse swimming gently',
      '12816:0:Diving through a reef',
      '11032:0:Pod of dolphins swimming in the sea',
      '4291:1:School of fish swimming',
      '4133:1:Dolphins underwater',
      '4406:1:Small shark swimming',
      '4020:1:Multicolored coral shot with fish projections',
      '44976:0:Large school of fish swim haphazardly along the seabed',
      '4021:1:Tropical freshwater fish and moss in a tank',
      '32286:0:Multi colored fish in the reef with a diver',
      '17950:0:Lion fish swimming in blue water',
      '4418:1:Reef with fish swimming',
      '4419:1:Fish swimming on a reef near a rock',
      '6964:0:Multi colored koi fish eating in the pond',
      '46212:0:Elephant seals defending their territory',
      '6966:0:School of Denison barbs with elephant fish in an aquarium',
      '46209:0:Elephants seals resting on the beach',
      '46210:0:Sea elephants resting and taking the sun on the beach',
      '47612:0:Sea lion taking a rest on the seashore',
      '45151:0:Sea lion swimming in a pond with green water',
      '48388:0:Group of sea lions sunbathing at the beach',
      '11094:0:Sea lion scratching and moving in the sand',
      '16948:0:Sea lions sleeping in the sand'
    ],
    birds_flight: [
      '19179:0:Seagulls on the boardwalk with the sea in the background',
      '45581:0:Sea birds flying in slow motion over the water',
      '17978:0:Flock of seagulls in the sky',
      '9782:0:Flocks of birds flying in the sky',
      '17972:0:Seagulls flying over the sea tracking shot',
      '15209:0:Seagulls against the horizon',
      '1706:1:Eagle gliding in a clear sky bottom view',
      '9317:0:Seagulls flying over the sky at sunset',
      '1200:1:Seagull and a boat at sea in slow motion',
      '22650:0:Pigeons laying in the rain',
      '45346:0:Seagulls landing on a railing in the wind',
      '17969:0:Seagulls flying over the sea before the storm',
      '48820:0:Close up of a golden eagle looking straight ahead',
      '45246:0:Seagull glides through the blue sky',
      '1906:1:Seabird on the beach',
      '15972:0:Seagulls flying in a clear sky',
      '45582:0:Flock of seagulls flying across the sky with a sunset',
      '36254:0:Seagulls flying in front of the sea on a sunny',
      '8671:0:Raven sits on ground in falling snow',
      '11394:0:Birds diving in the lake',
      '7311:0:Eagle in the snow closeup facing the camera',
      '15342:0:Seagulls at low tide',
      '11100:0:Eagle eats a fish in the lake',
      '26302:0:Seagulls flying against a bright orange sky',
      '11091:0:Eagle building a nest in a tree',
      '34007:0:Flock flying around a tree during sunset',
      '27368:0:Seagulls following a passenger ship',
      '25407:0:Bird flying by a golden sun'
    ],
    colorful_birds: [
      '4682:1:Swans swimming on the banks of a river',
      '4681:1:Group of flamingos on the shore of a lake',
      '11007:0:Big white birds caressing each other',
      '4649:1:Parrots on a branch in a nature reserve',
      '2560:1:Bird singing in a tree',
      '4666:1:Yellow bird on tree branch',
      '6957:0:Bird taking care of the chicks in the nest',
      '16165:0:White flamingos in the pond',
      '16937:0:Bird in a forest park',
      '8561:0:Hummingbirds fly and play on railing',
      '20656:0:Bulbul swaying in a tree',
      '40737:1:Two birds on the shore of a lake in',
      '46206:0:Little bird on a spring day',
      '14516:0:Duck drinking water in the lake',
      '7323:0:Two white owls staring',
      '16040:0:Peacock walking on sand',
      '32702:0:Flamingos in a lake in the jungle',
      '12438:0:Bird walking on the leaves in the water',
      '48859:0:Mother duck swimming through the water with her ducklings',
      '12557:0:Peacock standing with the sky in the background low view',
      '32387:0:White swans and ducks swimming in the lake',
      '6866:0:Parrot eating a sugar cane',
      '7094:0:Parrot eating close up',
      '48975:0:Young peacock displays its feathers to attract a female',
      '17042:0:Blue peacock looking around',
      '11329:0:White parrot in the wild',
      '16102:0:Tree and birds silhouettes in a sunset',
      '44983:0:Group of tropical parrots sitting on branches in an old',
      '14363:0:Close up of a parrot in nature',
      '27162:0:Duck swimming in the water of a river tracking shot',
      '30677:0:Flamingo birds resting on the ground',
      '11375:0:Goose walking in a lakeshore',
      '3300:1:Ducks in a meadow during an afternoon'
    ],
    forest: [
      '1489:1:Green veiled chameleon seen from one side',
      '1473:1:Lizard over a trunk at nature closeup',
      '1466:1:Green toad breathing with a dark background',
      '1484:1:Lizard looking for dinner in nature',
      '1487:1:Red frog on a log',
      '11380:0:Fox hunting birds in a pond',
      '4072:1:Brown bear walking',
      '4071:1:Pair of brown bears in the field',
      '4177:1:Gorilla monkeys at a safari park',
      '4073:1:Young brown bear walking through the field',
      '16035:0:Group of lemurs on a trunk',
      '16955:0:Monkey climbing tree branches',
      '17956:0:Lemurs sitting on a trunk in the jungle',
      '1468:1:Multicolor frog closing its eyes closeup shot',
      '1483:1:Green chameleon walking over a log',
      '1471:1:Chameleon moving its eyes one per time closeup',
      '32708:0:Lizard perched on a log',
      '11033:0:Mother and baby monkey in the forest'
    ],
    pets: [
      '22732:1:White cat lying among the grasses seen up close',
      '1539:1:Black cat with yellow eyes',
      '1494:1:Dog catches a ball in a river',
      '1552:1:Smiling dog',
      '1548:1:Panting dog',
      '1550:1:Dog sitting on log',
      '1538:1:White blue eyed cat',
      '1545:1:White cat with blue eyes',
      '9949:0:Couple of cats in the snow',
      '1537:1:Black cat sitting on a white bed',
      '1210:1:Two puppies side by side',
      '1541:1:Black cat in a cat house',
      '1546:1:Yellow eyed black cat close up',
      '1555:1:Dog standing on a log',
      '45868:0:Young corgi chasing after a tennis ball in the park',
      '1557:1:Dog catches a frisbee in mid air',
      '26381:0:Kitten hiding outside',
      '1479:1:Dog resting on the grass next to a dog',
      '1549:1:Dog jumping off a log',
      '3518:1:Dog running in the meadow',
      '1496:1:Cute dog giving the paw while sitting on',
      '50683:1:Panting border collie receives a small treat on',
      '50688:1:Playful border collie dog playing with a toy ball',
      '1211:1:Dog playing in slow motion',
      '4130:1:Albino dog sleeping',
      '45843:0:Happy pug running across a grassy park',
      '25094:0:Corgi dog running in an autumn forest',
      '1551:1:Dog licking nose',
      '1668:1:Cute dog inside a car looking around'
    ]
  };

  var library = null;

  function storage() {
    return Lampa.Storage;
  }

  function flag(name) {
    var value = storage().field(name);
    return value === true || value === 'true';
  }

  function sceneById(id) {
    for (var i = 0; i < SCENES.length; i++) {
      if (SCENES[i].id === id) return SCENES[i];
    }
    return null;
  }

  function canPlayHevc() {
    var video = document.createElement('video');
    return !!(video.canPlayType && video.canPlayType('video/mp4; codecs="hvc1"'));
  }

  function mixkitClips(scene) {
    return (MIXKIT_CLIPS[scene] || []).map(function (row) {
      var parts = row.split(':');
      var id = parts[0];
      var hd = parts[1] === '1';
      return {
        id: 'mk' + id,
        caption: parts.slice(2).join(':'),
        hd: hd,
        src: MIXKIT + id + '/' + id + '-' + (hd ? '1080' : '720') + '.mp4'
      };
    });
  }

  function appleClips(list, type) {
    var use4k = flag(SET.apple4k) && canPlayHevc();
    return list.filter(function (a) {
      return a.type === type && a.src && a.src.H2641080p && !APPLE_SKIP.test(a.name || '');
    }).map(function (a) {
      var name = String(a.name || '').replace(/\s\d$/, '');
      var label = a.accessibilityLabel || '';
      var place = label && label !== a.name && !APPLE_GENERIC_LABEL.test(label) ? label : '';
      return {
        id: 'ap' + a.id,
        caption: place ? name + ', ' + place : name,
        hd: true,
        // Сертификат sylvan.apple.com не проходит проверку, встроенная заставка Lampa тоже берёт видео по http
        src: (use4k && a.src.H2654k ? a.src.H2654k : a.src.H2641080p).replace('https:', 'http:')
      };
    });
  }

  // Список Apple Aerial общий со встроенной заставкой Lampa: берём из её кеша, иначе скачиваем
  function loadLibrary(call) {
    if (library) return call(library);
    var finish = function (list) {
      library = {};
      SCENES.forEach(function (scene) {
        library[scene.id] = scene.apple ? appleClips(list, scene.apple) : mixkitClips(scene.id);
      });
      call(library);
    };
    var cached = storage().get(AERIAL_STORAGE, '[]');
    if (Array.isArray(cached) && cached.length) return finish(cached);

    var net = new Lampa.Reguest();
    net.timeout(15000);
    net.silent(AERIAL_LIST, function (json) {
      var list = Array.isArray(json) ? json.filter(function (a) { return a.src && a.src.H2641080p; }) : [];
      if (list.length) storage().set(AERIAL_STORAGE, list);
      finish(list);
    }, function () {
      finish([]);
    });
  }

  function resetLibrary() {
    library = null;
  }

  function hiddenList() {
    var list = storage().get(SET.hidden, '[]');
    return Array.isArray(list) ? list : [];
  }

  function shuffle(list) {
    var copy = list.slice();
    for (var i = copy.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = copy[i];
      copy[i] = copy[j];
      copy[j] = t;
    }
    return copy;
  }

  // Кадры сцены без скрытых; «Только Full HD» не оставляет сцену почти пустой
  function playableClips(clips) {
    var hidden = hiddenList();
    var visible = clips.filter(function (c) { return hidden.indexOf(c.id) < 0; });
    if (!visible.length) visible = clips;
    if (!flag(SET.hdOnly)) return visible;
    var hd = visible.filter(function (c) { return c.hd; });
    return hd.length >= MIN_HD_CLIPS ? hd : visible;
  }

  function availableScenes(lib) {
    var withClips = SCENES.filter(function (s) { return lib[s.id] && lib[s.id].length; });
    var enabled = withClips.filter(function (s) { return flag(SET.scenePrefix + s.id); });
    return enabled.length ? enabled : withClips;
  }

  function isPinned(scene) {
    return !!scene && storage().field(SET.mode) === 'one' && storage().get(SET.fixed, '') === scene.id;
  }

  // Очередь сцен с историей: «назад» возвращает ровно то, что уже показывали
  function SceneList(lib, first) {
    this.scenes = availableScenes(lib);
    this.history = [];
    this.pos = -1;
    this.bag = [];
    if (first) this.push(first);
  }

  SceneList.prototype.push = function (scene) {
    this.history = this.history.slice(0, this.pos + 1);
    this.history.push(scene);
    if (this.history.length > 50) this.history.shift();
    this.pos = this.history.length - 1;
    return scene;
  };

  SceneList.prototype.current = function () {
    return this.history[this.pos] || null;
  };

  SceneList.prototype.pick = function (manual) {
    var current = this.current();
    var fixed = sceneById(storage().get(SET.fixed, ''));
    if (storage().field(SET.mode) === 'one' && fixed && !manual) return fixed;
    if (storage().field(SET.mode) === 'order') {
      var index = current ? this.scenes.indexOf(current) : -1;
      return this.scenes[(index + 1) % this.scenes.length];
    }
    if (!this.bag.length) {
      this.bag = shuffle(this.scenes);
      if (current && this.bag.length > 1 && this.bag[this.bag.length - 1] === current) this.bag.unshift(this.bag.pop());
    }
    return this.bag.pop();
  };

  // manual — листание кнопкой: даже при закреплённой сцене показываем другие
  SceneList.prototype.next = function (manual) {
    if (this.pos < this.history.length - 1) {
      this.pos++;
      return this.history[this.pos];
    }
    return this.push(this.pick(manual));
  };

  SceneList.prototype.prev = function () {
    if (this.pos > 0) this.pos--;
    return this.history[this.pos];
  };

  function Saver(params) {
    this.params = params || {};
    this.timers = {};
    this.token = 0;
    this.fails = 0;
    this.bag = [];
    this.destroyed = false;
  }

  Saver.prototype.create = function () {
    var _this = this;
    this.html = Lampa.Template.get('screensaver');
    this.html.addClass('ssp');
    this.html.find('.screensaver__slides').remove();

    this.stage = $('<div class="ssp__stage"></div>');
    this.videos = [this.makeVideo(), this.makeVideo()];
    this.active = 1;
    this.stage.append(this.videos[0]).append(this.videos[1]);
    this.dim = $('<div class="ssp__dim"></div>').css('opacity', (parseInt(storage().field(SET.dim), 10) || 0) / 100);
    this.preload = $('<div class="screensaver__preload"></div>');
    this.info = $('<div class="ssp__info"><div class="ssp__name"></div><div class="ssp__caption"></div></div>');
    this.toastEl = $('<div class="ssp__toast"></div>');
    this.hintEl = $('<div class="ssp__hint">◀ ▶ сцены · ▲ закрепить сцену · ▼ скрыть кадр · другие кнопки — выход</div>');
    this.nav = $('<div class="ssp__nav ssp__nav--prev">‹</div><div class="ssp__nav ssp__nav--next">›</div>');

    this.html.prepend(this.preload).prepend(this.dim).prepend(this.stage);
    this.html.append(this.info).append(this.toastEl).append(this.hintEl).append(this.nav);

    if (flag(SET.clock)) {
      this.time = Lampa.Utils.time(this.html);
      if (this.time && this.time.tik) this.time.tik();
    } else this.html.find('.screensaver__datetime').remove();

    this.bindControls();
    if (flag(SET.keys) && flag(SET.hint)) this.flash(this.hintEl, HINT_TIME, 'hint');

    loadLibrary(function (lib) {
      if (_this.destroyed) return;
      _this.lib = lib;
      var first = sceneById(_this.params.scene);
      _this.list = new SceneList(lib, first && lib[first.id].length ? first : null);
      _this.startScene(_this.list.current() || _this.list.next());
    });
  };

  Saver.prototype.makeVideo = function () {
    var video = document.createElement('video');
    video.className = 'ssp__video';
    video.muted = true;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('preload', 'auto');
    return video;
  };

  Saver.prototype.bindControls = function () {
    var _this = this;
    var arrows = [KEY.left, KEY.right, KEY.up, KEY.down];
    this.onKeyDown = function (e) {
      var code = e.keyCode;
      if (!flag(SET.keys) || arrows.indexOf(code) < 0) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (code === KEY.right) _this.nextScene(true);
      if (code === KEY.left) _this.prevScene();
      if (code === KEY.up) _this.togglePin();
      if (code === KEY.down) _this.hideClip();
    };
    this.onKeyUp = function (e) {
      if (flag(SET.keys) && arrows.indexOf(e.keyCode) >= 0) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp, true);

    this.html.on('mousemove', function () {
      _this.html.addClass('ssp--mouse');
      _this.later('mouse', MOUSE_IDLE, function () {
        _this.html.removeClass('ssp--mouse');
      });
    });
    this.nav.on('click', function (e) {
      e.stopPropagation();
      if ($(this).hasClass('ssp__nav--next')) _this.nextScene(true);else _this.prevScene();
    });
  };

  Saver.prototype.later = function (name, ms, fn) {
    clearTimeout(this.timers[name]);
    this.timers[name] = setTimeout(fn, ms);
  };

  Saver.prototype.flash = function (el, ms, name) {
    el.addClass('visible');
    this.later(name, ms, function () {
      el.removeClass('visible');
    });
  };

  Saver.prototype.toast = function (text) {
    this.toastEl.text(text);
    this.flash(this.toastEl, TOAST_TIME, 'toast');
  };

  Saver.prototype.sceneDuration = function () {
    return (parseInt(storage().field(SET.duration), 10) || 5) * 60000;
  };

  Saver.prototype.fadeTime = function () {
    var fade = FADE[storage().field(SET.transition)];
    return fade === undefined ? FADE.fade : fade;
  };

  Saver.prototype.startScene = function (scene) {
    if (!scene || this.destroyed) return;
    this.scene = scene;
    this.sceneStart = Date.now();
    this.bag = [];
    this.sceneTitlePending = true;
    this.playClip(this.nextClip());
  };

  Saver.prototype.nextClip = function () {
    var clips = playableClips(this.lib[this.scene.id]);
    if (!this.bag.length) {
      this.bag = shuffle(clips);
      if (this.shown && this.bag.length > 1 && this.bag[this.bag.length - 1] === this.shown) this.bag.unshift(this.bag.pop());
    }
    return this.bag.pop();
  };

  // Кадр сыгран: дальше следующий кадр этой сцены или следующая сцена, если её время вышло
  Saver.prototype.advance = function () {
    var elapsed = Date.now() - this.sceneStart;
    if (!isPinned(this.scene) && elapsed >= this.sceneDuration() - PRELOAD_LEAD * 1000) this.nextScene();
    else this.playClip(this.nextClip());
  };

  // Текущий кадр сам переходит к следующему: незадолго до конца, по окончании или если сцена слишком затянулась
  Saver.prototype.watch = function (video, clip) {
    var _this = this;
    var token = this.token;
    var advanced = false;
    var goOn = function () {
      if (advanced || token !== _this.token) return;
      advanced = true;
      _this.advance();
    };
    video.ontimeupdate = function () {
      if (!video.duration || token !== _this.token || _this.shown !== clip) return;
      var lead = (PRELOAD_LEAD + _this.fadeTime() / 1000) * (video.playbackRate || 1);
      var overrun = !isPinned(_this.scene) && Date.now() - _this.sceneStart > _this.sceneDuration() + SCENE_OVERRUN;
      if (overrun || video.currentTime >= video.duration - lead) goOn();
    };
    video.onended = goOn;
  };

  Saver.prototype.playClip = function (clip) {
    var _this = this;
    if (!clip || this.destroyed) return;
    var token = ++this.token;
    var target = this.videos[1 - this.active];
    var speed = parseFloat(storage().field(SET.speed)) || 1;

    clearTimeout(this.timers.load);
    clearTimeout(this.timers.loading);
    this.detach(target);
    target.loop = false;
    target.src = clip.src;

    if (this.shown) {
      this.later('loading', LOADING_NOTICE, function () {
        if (token === _this.token) _this.toast('Загружается: ' + clip.caption);
      });
    }
    target.onloadedmetadata = function () {
      target.defaultPlaybackRate = speed;
      target.playbackRate = speed;
    };
    target.onplaying = function () {
      if (token !== _this.token) return;
      target.onplaying = null;
      clearTimeout(_this.timers.load);
      clearTimeout(_this.timers.loading);
      _this.fails = 0;
      _this.swap(clip);
      _this.watch(target, clip);
    };
    target.onerror = function () {
      if (token === _this.token) _this.failed();
    };
    this.later('load', LOAD_TIMEOUT, function () {
      if (token === _this.token) _this.failed();
    });

    try {
      var promise = target.play();
      if (promise && promise['catch']) promise['catch'](function () {});
    } catch (e) {}
  };

  Saver.prototype.detach = function (video) {
    video.onplaying = video.onended = video.onerror = video.ontimeupdate = video.onloadedmetadata = null;
  };

  Saver.prototype.unload = function (video) {
    this.detach(video);
    video.pause();
    video.removeAttribute('src');
    try { video.load(); } catch (e) {}
  };

  Saver.prototype.failed = function () {
    var _this = this;
    this.fails++;
    if (this.fails >= MAX_FAILS) {
      this.toast('Видео не загружаются, попробую ещё раз через минуту');
      this.later('retry', RETRY_AFTER, function () {
        _this.fails = 0;
        _this.playClip(_this.nextClip());
      });
      return;
    }
    this.playClip(this.nextClip());
  };

  Saver.prototype.swap = function (clip) {
    var _this = this;
    var fade = this.fadeTime();
    var incoming = this.videos[1 - this.active];
    var outgoing = this.videos[this.active];

    this.active = 1 - this.active;
    this.shown = clip;
    this.shownScene = this.scene;
    this.preload.remove();
    incoming.style.transitionDuration = fade + 'ms';
    outgoing.style.transitionDuration = fade + 'ms';
    incoming.className = 'ssp__video visible';
    outgoing.className = 'ssp__video';
    this.detach(outgoing);
    this.later('cleanup', fade + 100, function () {
      if (_this.videos[_this.active] !== outgoing) _this.unload(outgoing);
    });
    this.showInfo(clip);
  };

  Saver.prototype.showInfo = function (clip) {
    var mode = storage().field(SET.title);
    var sceneStart = this.sceneTitlePending;
    this.sceneTitlePending = false;
    this.info.find('.ssp__name').text(this.scene.name);
    this.info.find('.ssp__caption').text(clip.caption);
    if (mode === 'off') return this.info.removeClass('visible');
    if (mode === 'always') return this.info.addClass('visible');
    if (sceneStart) this.flash(this.info, TITLE_BRIEF_TIME, 'info');
  };

  // Кнопки действуют на то, что на экране, а не на то, что ещё загружается
  Saver.prototype.cancelPending = function () {
    if (!this.shown) return;
    this.token++;
    clearTimeout(this.timers.load);
    clearTimeout(this.timers.loading);
    this.unload(this.videos[1 - this.active]);
    if (this.shownScene && this.shownScene !== this.scene) {
      this.scene = this.shownScene;
      var index = this.list.history.lastIndexOf(this.scene);
      if (index >= 0) this.list.pos = index;
    }
    this.watch(this.videos[this.active], this.shown);
  };

  Saver.prototype.nextScene = function (manual) {
    if (this.list) this.startScene(this.list.next(manual));
  };

  Saver.prototype.prevScene = function () {
    if (this.list) this.startScene(this.list.prev());
  };

  Saver.prototype.togglePin = function () {
    if (!this.shown) return;
    this.cancelPending();
    if (isPinned(this.scene)) {
      storage().set(SET.mode, 'shuffle');
      storage().set(SET.fixed, '');
      this.sceneStart = Date.now();
      this.toast('Закрепление снято: сцены снова сменяются');
    } else {
      storage().set(SET.fixed, this.scene.id);
      storage().set(SET.mode, 'one');
      this.toast('Сцена ' + this.scene.name + ' закреплена и будет показываться всегда');
    }
  };

  Saver.prototype.hideClip = function () {
    var clip = this.shown;
    if (!clip) return;
    this.cancelPending();
    var hidden = hiddenList();
    if (hidden.indexOf(clip.id) < 0) hidden.push(clip.id);
    storage().set(SET.hidden, hidden);
    this.bag = this.bag.filter(function (c) { return c !== clip; });
    this.toast('Кадр скрыт и больше не покажется. Вернуть: Настройки → Заставка');
    this.playClip(this.nextClip());
  };

  Saver.prototype.render = function () {
    return this.html;
  };

  Saver.prototype.destroy = function () {
    var _this = this;
    this.destroyed = true;
    this.token++;
    for (var name in this.timers) clearTimeout(this.timers[name]);
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('keyup', this.onKeyUp, true);
    (this.videos || []).forEach(function (video) {
      _this.unload(video);
    });
    if (this.time && this.time.destroy) this.time.destroy();
    if (this.html) this.html.remove();
  };

  function showNow(params) {
    Lampa.Controller.toggle('settings_component');
    setTimeout(function () {
      Lampa.Screensaver.show(TYPE, params || {});
    }, START_DELAY);
  }

  function plural(n, one, few, many) {
    var mod10 = n % 10;
    var mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
    return many;
  }

  function clipCount(n) {
    return n + ' ' + plural(n, 'съёмка', 'съёмки', 'съёмок');
  }

  var ui = {};

  function setDescr(item, text) {
    if (!item) return;
    var descr = item.find('.settings-param__descr');
    if (!descr.length) descr = $('<div class="settings-param__descr"></div>').appendTo(item);
    descr.text(text);
  }

  var MODE_TITLES = { shuffle: 'Случайно', order: 'По порядку', one: 'Одна выбранная' };

  function refreshUi() {
    var scene = sceneById(storage().get(SET.fixed, ''));
    var pinned = storage().field(SET.mode) === 'one' && scene;
    setDescr(ui.pick, pinned ? 'Сейчас всегда показывается: ' + scene.name : 'Не выбрана: сцены сменяют друг друга');
    var hidden = hiddenList().length;
    setDescr(ui.unhide, hidden ? 'Скрыто кнопкой ▼: ' + clipCount(hidden) : 'Скрытых кадров нет');
    if (ui.pick) ui.pick.parent().find('[data-name="' + SET.mode + '"] .settings-param__value').text(MODE_TITLES[storage().field(SET.mode)] || '');
  }

  function backToSettings() {
    Lampa.Controller.toggle('settings_component');
    refreshUi();
  }

  function sceneMenu(scene) {
    Lampa.Select.show({
      title: scene.name,
      items: [
        { title: 'Показывать всегда', subtitle: 'Закрепить: другие сцены показываться не будут', action: 'pin' },
        { title: 'Посмотреть сейчас', subtitle: 'Запустить заставку с этой сцены', action: 'watch' }
      ],
      onSelect: function (a) {
        if (a.action === 'watch') return showNow({ scene: scene.id });
        storage().set(SET.fixed, scene.id);
        storage().set(SET.mode, 'one');
        Lampa.Noty.show('Сцена ' + scene.name + ' будет показываться всегда');
        backToSettings();
      },
      onBack: openPicker
    });
  }

  function openPicker() {
    loadLibrary(function (lib) {
      var fixed = storage().field(SET.mode) === 'one' ? storage().get(SET.fixed, '') : '';
      var rows = [{ title: 'Без закрепления', subtitle: 'Сцены сменяют друг друга', reset: true, selected: !fixed }];
      SCENES.forEach(function (scene) {
        var count = (lib[scene.id] || []).length;
        if (count) rows.push({ title: scene.name, subtitle: clipCount(count) + ': ' + scene.about, scene: scene, selected: scene.id === fixed });
      });
      Lampa.Select.show({
        title: 'Выбрать заставку',
        items: rows,
        onSelect: function (a) {
          if (!a.reset) return sceneMenu(a.scene);
          storage().set(SET.mode, 'shuffle');
          storage().set(SET.fixed, '');
          Lampa.Noty.show('Закрепление снято');
          backToSettings();
        },
        onBack: backToSettings
      });
    });
  }

  function param(name, type, def, title, descr, extra) {
    var data = {
      component: COMPONENT,
      param: { name: name, type: type, 'default': def },
      field: { name: title, description: descr }
    };
    for (var key in extra || {}) {
      if (key === 'values') data.param.values = extra.values;else data[key] = extra[key];
    }
    Lampa.SettingsApi.addParam(data);
  }

  function heading(title) {
    Lampa.SettingsApi.addParam({ component: COMPONENT, param: { name: COMPONENT + '_' + title, type: 'title' }, field: { name: title } });
  }

  var ICON = '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">' +
    '<rect x="2" y="4" width="20" height="14" rx="3" stroke="currentColor" stroke-width="2"/>' +
    '<path d="M5 15l4.5-5 3 3.5L15 11l4 4" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' +
    '<circle cx="16.5" cy="8" r="1.5" fill="currentColor"/>' +
    '<path d="M8 21h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

  function addSettings() {
    Lampa.SettingsApi.addComponent({ component: COMPONENT, name: 'Заставка', icon: ICON });

    heading('Когда показывать');
    param('screensaver', 'trigger', true, 'Показывать заставку', 'Запускать заставку, когда приложением не пользуются');
    param('screensaver_time', 'select', '5', 'Через сколько запускать', 'Время без нажатий до запуска заставки', {
      values: { '1': '1 минута', '2': '2 минуты', '3': '3 минуты', '5': '5 минут', '10': '10 минут', '15': '15 минут', '30': '30 минут' }
    });
    param('screensaver_type', 'select', TYPE, 'Тип заставки', 'Настройки ниже работают для типа «Видео с животными»', {
      values: { plus: 'Видео с животными', aerial: 'Apple Aerial (встроенная)', nature: 'Фото', cub: 'CUB', chrome: 'ChromeCast' }
    });
    param('ssp_run', 'button', '', 'Запустить сейчас', 'Посмотреть заставку с текущими настройками', {
      onChange: function () { showNow(); }
    });

    heading('Что показывать');
    param(SET.mode, 'select', 'shuffle', 'Порядок сцен', 'Одна выбранная — всегда одна и та же сцена', {
      values: MODE_TITLES,
      onChange: refreshUi
    });
    param('ssp_pick', 'button', '', 'Выбрать заставку', ' ', {
      onRender: function (item) { ui.pick = item; refreshUi(); },
      onChange: openPicker
    });
    SCENES.forEach(function (scene) {
      param(SET.scenePrefix + scene.id, 'trigger', true, scene.name, scene.about);
    });
    param('ssp_unhide', 'button', '', 'Вернуть скрытые кадры', ' ', {
      onRender: function (item) { ui.unhide = item; refreshUi(); },
      onChange: function () {
        storage().set(SET.hidden, []);
        Lampa.Noty.show('Скрытые кадры снова будут показываться');
        refreshUi();
      }
    });

    heading('Смена сцен');
    param(SET.duration, 'select', '5', 'Длительность сцены', 'Сколько показывается одна сцена, потом начинается следующая', {
      values: { '2': '2 минуты', '3': '3 минуты', '5': '5 минут', '10': '10 минут', '15': '15 минут', '30': '30 минут' }
    });
    param(SET.transition, 'select', 'fade', 'Смена кадров', 'Как один кадр сменяется другим', {
      values: { fade: 'Плавное растворение', fast: 'Быстрое растворение', none: 'Сразу' }
    });
    param(SET.speed, 'select', '1', 'Скорость', 'Скорость воспроизведения', {
      values: { '0.5': '0.5× — замедленно', '0.75': '0.75×', '1': 'Обычная', '1.25': '1.25×', '1.5': '1.5×' }
    });
    param(SET.hdOnly, 'trigger', false, 'Только Full HD', 'Пропускать съёмки, у которых есть только 720p');
    param(SET.apple4k, 'trigger', false, 'Deep Sea в 4K', 'Нужна поддержка HEVC. Если устройство не умеет, будет 1080p', {
      onChange: resetLibrary
    });

    heading('Оформление');
    param(SET.clock, 'trigger', true, 'Часы и дата', 'Показывать время поверх заставки');
    param(SET.title, 'select', 'brief', 'Название сцены', 'Название сцены и подпись к кадру', {
      values: { always: 'Всегда', brief: 'В начале сцены', off: 'Не показывать' }
    });
    param(SET.dim, 'select', '0', 'Затемнение', 'Приглушить яркость, например ночью', {
      values: { '0': 'Нет', '20': 'Слабое', '40': 'Среднее', '60': 'Сильное', '80': 'Очень сильное' }
    });

    heading('Управление');
    param(SET.keys, 'trigger', true, 'Кнопки пульта', '◀ ▶ — предыдущая и следующая сцена, ▲ — закрепить сцену, ▼ — скрыть кадр. Остальные кнопки закрывают заставку');
    param(SET.hint, 'trigger', true, 'Подсказка по кнопкам', 'Показывать подсказку в начале заставки');
  }

  function addStyles() {
    if (document.getElementById('screensaver-plus-style')) return;
    var css = '' +
      '.ssp{background:#000}' +
      '.ssp__stage,.ssp__dim{position:absolute;top:0;left:0;right:0;bottom:0}' +
      '.ssp__video{position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;opacity:0;transition-property:opacity;transition-timing-function:ease-in-out}' +
      '.ssp__video.visible{opacity:1}' +
      '.ssp__dim{background:#000;pointer-events:none}' +
      '.ssp__info{position:absolute;left:4em;bottom:4em;max-width:60%;opacity:0;transition:opacity 1s;text-shadow:0 0 1em rgba(0,0,0,.6)}' +
      '.ssp__info.visible{opacity:1}' +
      '.ssp__name{font-size:2.6em;font-weight:600;line-height:1.2}' +
      '.ssp__caption{font-size:1.4em;opacity:.75;margin-top:.3em}' +
      '.ssp__toast,.ssp__hint{position:absolute;left:50%;transform:translateX(-50%);padding:.7em 1.4em;border-radius:1em;background:rgba(0,0,0,.55);font-size:1.3em;white-space:nowrap;opacity:0;transition:opacity .4s;pointer-events:none}' +
      '.ssp__toast{top:3em}' +
      '.ssp__hint{bottom:2em;font-size:1.1em}' +
      '.ssp__toast.visible,.ssp__hint.visible{opacity:1}' +
      '.ssp__nav{position:absolute;top:50%;margin-top:-1.5em;width:1.6em;height:1.6em;line-height:1.45em;text-align:center;font-size:2.4em;border-radius:50%;background:rgba(0,0,0,.45);cursor:pointer;opacity:0;transition:opacity .3s}' +
      '.ssp__nav--prev{left:1em}' +
      '.ssp__nav--next{right:1em}' +
      '.ssp--mouse .ssp__nav{opacity:.85}' +
      '.ssp__nav:hover{background:rgba(255,255,255,.25)}';
    $('<style id="screensaver-plus-style"></style>').text(css).appendTo('head');
  }

  function start() {
    if (!Lampa.Screensaver || !Lampa.Screensaver.class_list) return;
    Lampa.Screensaver.class_list[TYPE] = Saver;
    addStyles();
    addSettings();
    // Выбранный раньше тип заставки хранится явно, поэтому видеозаставку включаем один раз при установке
    if (!storage().get(INSTALLED, false)) {
      storage().set(INSTALLED, true);
      storage().set('screensaver_type', TYPE);
    }
  }

  if (window.appready) start();
  else Lampa.Listener.follow('app', function (e) {
    if (e.type === 'ready') start();
  });
})();
