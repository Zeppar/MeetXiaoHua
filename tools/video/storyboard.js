/*
 * 《后山的猫》分镜 v3 —— 改视频主要改这个文件，改完运行：node tools/video/make.js 样片
 *
 * 每个镜头一行：[镜号, 画面, 台词, 选项]
 *
 * 画面（一个，或者用 [ ] 放几个依次播放，时长平均分；选项里 w: [1, 2] 可以调比例）
 *   photo('cats/年轻的大老猫.jpg')                    video-drafts/Cats 里的照片，铺满画面，带一点慢推
 *   photo('cats/xx.jpg', [0.5, 0.5, 1], [0.5, 0.55, 1.2])   推镜：[横向位置, 纵向位置, 放大倍数]，位置是 0~1
 *   vid('三只猫又在吃饭.mp4', { in: 3 })               video-drafts/Cats 里的视频，从第 3 秒开始；reverse: true 倒放；end: 14.5 让它停在第 14.5 秒
 *   ph('待拍画面的说明\n第二行小字')                   黑底「待实拍」占位
 *   fade('图A', '图B', { at: 1, dur: 2 })              图 A 慢慢变成图 B（P 掉猫的空镜就是这么用的）
 *   app('home', { note: '画面上方的小字' })            小程序截图（build/shots 里）
 *   black / { t: 'title' } / { t: 'chapter' } / { t: 'family' } / { t: 'flip' } / { t: 'credits' } / { t: 'text' }
 *
 * 台词：'普通一句' 口播（底部字幕）；'#一句' 只上字幕不念；'|' 停顿 1.5 秒
 *
 * 选项（都可以不写；带 * 的会一直沿用到下次再写）
 *   min 至少几秒   trans 和上一镜怎么接：fade / fast / dissolve / cut   lead 第一句前空几秒
 *   present 「现在」：满屏（不写就按画面自动判断，真实照片和视频是带黑边的回忆画面）
 *   grade* 调色：summer 盛夏 / autumn 初秋 / late 深秋 / winter 冬天 / warm 回暖 / none
 *   counter* 左上角「后山的猫」数字；{ to: 4, line: 2 } 在第 3 句台词时变；null 隐藏
 *   rain* 雨声 0~1   amb* 风声 0~1   rainfx 画面下雨 'down' / 'up'   snow 飘雪 true / 'up'
 *   freeze 定格人物卡 { name, crime, dur }   rewind 倒带画面效果   grey / ungrey 慢慢褪色 / 回色
 *   bars: 'retract' 最后 1.4 秒黑边收起   sfx 音效 [[第几秒, '声音文件名', 音量]]，秒数写 -0.4 表示结束前 0.4 秒
 */

const IMAGES = {
  mountain: '/miniprogram/assets/art/mountain.jpg', // 后山老照片（小屋背景就是它做的）
  'mountain-empty': '/video-drafts/空镜/老照片_去掉猫.png',
  'v1-end': '/video-drafts/空镜/开场最后一帧_原图.png',
  'v1-empty': '/video-drafts/空镜/开场最后一帧_去掉猫.png',
  'room-bg': '/tools/video/build/family-bg.jpg', // 全家福背景：P 掉猫的老照片做成小屋画风（stylize.py 生成）
  map: '/docs/intro/shots/05-map.png',
  pet: '/docs/intro/shots/07-pet.png',
  friends: '/docs/intro/shots/10-friends.png'
}

const ph = (label) => ({ t: 'ph', label })
const photo = (src, from = [0.5, 0.5, 1], to = [from[0], from[1], from[2] * 1.07], extra) => ({ t: 'photo', src, from, to, ...extra })
const vid = (file, o = {}) => ({ t: 'vid', file, in: 0, rate: 1, ...o })
const fade = (a, b, o = {}) => ({ t: 'fade', a, b, at: 0.6, dur: 2.2, ...o })
const app = (src, extra) => ({ t: 'app', src, ...extra })
const black = { t: 'black' }
const chapter = (text) => ({ t: 'chapter', text })
const PRESENT = { present: true, grade: 'winter', snow: true }

// 结尾画面外那一声猫叫（video-drafts/声音/ 里挑一个）
const MEOW = '候选猫叫1_大佬猫下山找吃的_9.4秒'

const SHOTS = [
  // ———————— 序章 · 山空了 ————————
  ['0', black, [], { min: 2.4, trans: 'cut', amb: 0, sfx: [[0.3, '敲碗_两下', 1]] }],
  ['1', vid('三只猫又在吃饭.mp4', { end: 14.5 }), ['我家后山，前前后后住过七只猫。'], { grade: 'summer', amb: 1, counter: null }],
  ['1b', fade('v1-end', 'v1-empty', { at: 0.8, dur: 2.6 }), ['|', '|'], { trans: 'cut' }],
  ['2', ph('今天的后山（冬天）\n后期加飘雪'), ['今天，最后一只也走了。'], { ...PRESENT, trans: 'cut', amb: 0.6 }],
  ['3', ph('今天的后山（冬天）\n后期加飘雪'), ['|', '其中有一只，我只认识了一个月。', '|', '后来，我用自己的方式，', '把它们留在了身边。'], { ...PRESENT, trans: 'cut' }],
  ['4', { t: 'title', text: '后山的猫', sub: '七只猫，和一个冬天' }, [], { min: 4.5, amb: 0.8 }],

  // ———————— 第一章 · 大老猫 ————————
  ['c1', chapter('一 · 大老猫'), [], { min: 1.8 }],
  ['5', photo('cats/年轻的大老猫.jpg', [0.53, 0.47, 1.4], [0.53, 0.47, 1.75]), ['故事，要从一只大老猫说起。'], { grade: 'summer', counter: 6 }],
  ['6', [photo('cats/一家三口.jpg'), photo('cats/家庭聚会.jpg')], ['有一天，它带着五个孩子，', '搬进了我家后山。']],
  ['7', [photo('cats/小小白和小痣小时候.png'), photo('cats/小时候的小黑.jpg'), photo('cats/小痣和小小黑.jpg'), photo('cats/小小白和小小黑.jpg')], ['小小白，小小黑，小痣，小黑，小白。', '五个小家伙，整天挤在大老猫身边。']],
  ['8', vid('三只猫又在吃饭.mp4', { in: 0.5 }), ['从那天起，', '我就成了它们的饭票。']],
  ['9', [photo('cats/大佬猫询问晚饭时间.jpg'), vid('大佬猫等晚饭.mp4', { in: 2 })], ['后来，大老猫比我还准时。', '饭点一到，它就蹲在窗外，', '隔着窗户看我：饭呢？']],
  ['9b', photo('cats/家庭聚会.jpg', [0.5, 0.5, 1.15], [0.5, 0.5, 1]), ['那时候我以为，', '日子会一直这么热闹下去。', '|', '直到那场雨。'], { rain: 0.35 }],

  // ———————— 第二章 · 雨 ————————
  ['c2', chapter('二 · 雨'), [], { min: 1.8, rain: 0.7 }],
  ['10', black, ['那场雨，下了一整夜。'], { rain: 1, rainfx: 'down', lead: 1.2 }],
  ['11', photo('cats/小小白和小小黑.jpg', [0.52, 0.42, 1.6], [0.52, 0.42, 2.2]), ['雨停了。', '|', '小小白和小小黑，没有回来。'], { rain: 0.15, grey: true, counter: { to: 4, line: 1 } }],
  ['12', [photo('cats/年轻的小白.jpg'), photo('cats/小黑趴着休息.jpg'), photo('cats/休息的小痣.jpg', [0.55, 0.5, 1.3], [0.55, 0.45, 2])], ['后山上，只剩下大老猫，和三个孩子。', '小痣的脸上，有一颗小小的痣，', '我就叫它小痣。'], { rain: 0, w: [1, 1, 2] }],
  ['13', black, ['然后，又是一场大雨。'], { rain: 1, rainfx: 'down', lead: 1.2 }],
  ['14', photo('cats/小痣.jpg', [0.45, 0.72, 1], [0.45, 0.72, 1.3]), ['这一次，小痣跑丢了。', '|'], { rain: 0.25, counter: { to: 3, line: 0 } }],
  ['15', photo('cats/大老猫独自吃饭.jpg'), ['没过几天，大老猫也不见了。', '后山一下子，空了一半。'], { rain: 0, counter: { to: 2, line: 0 } }],
  ['16', photo('mountain-empty', [0.5, 0.6, 1.1], [0.5, 0.62, 1.22]), ['我以为，它们不会再回来了。'], { min: 5 }],
  ['17', [photo('cats/小痣没吃到猫粮很伤心.jpg'), photo('cats/大老猫爬树.jpg')], ['可是几天以后，', '|', '小痣回来了。', '|', '我一直相信，', '是大老猫出去，', '一点一点，把它找了回来。'], { counter: { to: 4, line: 1 } }],
  ['17b', photo('cats/大老猫爬树.jpg', [0.5, 0.45, 1.3], [0.5, 0.45, 1.55]), ['原来猫，也会找孩子。']],

  // ———————— 第三章 · 饭盆保卫战 ————————
  ['c3', chapter('三 · 饭盆保卫战'), [], { min: 1.8 }],
  ['18', vid('三只猫又在吃饭2.mp4'), ['日子，又热闹了起来。']],
  ['19', [photo('cats/小白来找我玩.jpg'), photo('cats/小白吃猫条.jpg'), photo('cats/小白玩小棍.jpg'), photo('cats/小白爬树.jpg')], ['小白最黏人。', '一看见我，尾巴就竖起来，', '意思是：猫条呢？'], { trans: 'fast' }],
  ['20', photo('cats/小黑偷看.jpg', [0.5, 0.5, 1], [0.5, 0.47, 1.35]), ['小黑胆子小，', '永远趴在墙头，偷偷看我。']],
  ['21', vid('大老猫小白小黑吃猫粮.mp4'), ['可后山这盆饭，', '惦记的可不只它们。']],
  ['22', [photo('cats/日本猫开始侦查.png', [0.5, 0.5, 1], [0.5, 0.5, 1.04], { fit: 'contain' }), vid('日本猫开始巡逻.mp4', { in: 2 }), vid('老日本偷饭吃视频.mp4')], ['这位，日本猫。', '我一转身，它就来了。', '吃完就走，连声谢谢都没有。'], { freeze: { name: '日本猫', crime: '偷饭', dur: 2.2 }, sfx: [[0.15, '敲碗_一下', 0.7]] }],
  ['23', [vid('大黄狗偷饭.mp4'), vid('大黄狗来偷饭吃.mp4', { in: 17 })], ['还有这位，大黄狗。', '专挑我不在的时候，', '来个光盘行动。'], { freeze: { name: '大黄狗', crime: '偷饭', dur: 2.2 }, sfx: [[0.15, '敲碗_一下', 0.7]] }],
  ['24', photo('cats/通缉令.jpg', [0.5, 0.5, 1], [0.5, 0.5, 1.05], { fit: 'contain' }), ['忍无可忍，', '我发了一张通缉令。', '|']],
  ['25', vid('老母鸡也来找东西吃.mp4'), ['至于老母鸡——', '它倒不偷饭，', '就是没事来家里溜达一圈，', '像个来查岗的。'], { freeze: { name: '老母鸡', crime: '查岗', dur: 2.2 }, sfx: [[0.15, '敲碗_一下', 0.7]] }],
  ['25b', vid('大老猫小白小黑吃猫粮.mp4', { in: 3 }), ['我以为，这就是后山全部的故事了。', '|', '直到那天，我在路边，遇见了小花。']],

  // ———————— 第四章 · 小花 ————————
  ['c4', chapter('四 · 小花'), [], { min: 1.8, grade: 'autumn' }],
  ['26', ph('路边那个大电箱'), ['那天我出门溜达，', '路边的大电箱旁边，', '蹲着一只狸花猫。']],
  ['27', vid('脚不好的小花.mp4'), ['它的腿坏了，', '就那样，一直待在那里。']],
  ['28', [photo('cats/小花看你.jpg'), photo('cats/开心的小花.jpg', [0.5, 0.42, 1], [0.5, 0.42, 1.18])], ['我把它带回了家，', '给它起名，叫小花。'], { w: [1, 1.4] }],
  ['29', [photo('cats/小花开心的吃猫条2.jpg'), photo('cats/小花开心的吃猫条3.png'), vid('小花很开心.mp4')], ['那一个月，', '它大概吃掉了这辈子最多的猫条。']],
  ['30', vid('小花使用手工自动猫粮机.mp4'), ['我还给它做了一个喂食器。', '虽然，有点丑。']],
  ['31', [photo('cats/小花的美照.JPG'), vid('小花在院子里游玩.mp4')], ['它的腿，一天天好起来。', '能跑了，能跳了，', '尾巴也翘得老高。'], { min: 9 }],
  ['32', [photo('cats/小花和小白变成了好朋友.jpg'), vid('小白和小花一起在树上玩.mp4', { in: 2 }), photo('cats/小白小黑和小花在吃饭.jpg')], ['它还和后山的小白，成了好朋友。', '一起爬树，一起抢饭。']],
  ['33', [photo('cats/午睡的小花.jpg'), photo('cats/小花困了.jpg')], ['那时候我不知道，', '|', '这是它最后的一个月。']],
  ['34', black, ['小花得了猫瘟。'], { trans: 'cut', amb: 0, lead: 1, min: 4 }],
  ['35', black, ['我把它送到医院，', '|', '没能救回来。', '|'], { trans: 'cut' }],
  ['36', ph('后山远景，埋它的地方\n不用拍清楚'), ['我把它埋在了后山。', '离它的好朋友小白，不远。', '|'], { amb: 0.4 }],

  // ———————— 第五章 · 遇见小花猫 ————————
  ['c5', chapter('五 · 遇见小花猫'), [], { min: 1.8, grade: 'none', counter: null, amb: 0.7 }],
  ['37', ph('手机录屏：相册里小花的照片\n往上滑，几张就到头'), ['后来我翻手机，', '它的照片，就这么几张。']],
  ['38', ph('你在电脑前写代码\n只拍手和屏幕'), ['我怕有一天，', '连它长什么样，都记不清了。', '|', '我想用自己的方式，', '把它们留在身边。', '所以，我做了一个小程序。']],
  ['39', app('home', { note: '小程序首页' }), ['名字叫，遇见小花猫。', '|', '小花，就是它。']],
  ['40', app('camera', { note: '拍一张照片' }), ['在路上遇见一只猫，拍下来，', '它就变成一张贴纸。']],
  ['41', { t: 'flip', real: 'cats/小白在思考.jpg', crop: [0.5, 0.56, 1.35], cartoon: 'avatar-bai', name: '小白' }, ['可以是它真实的样子，', '也可以，变成卡通。']],
  ['42', app('album-tall', { note: '图鉴', scroll: [0, 'auto'], top: 'album' }), ['每一只，都收进图鉴。', '下次再遇见，它会认得：', '这是你们第几次见面。']],
  ['43', app('map', { note: '足迹地图（地图底图为示意）' }), ['在哪儿遇见的，都记在地图上，', '只有你自己看得见。']],
  ['44', app('pet', { note: '撸猫' }), ['想它的时候，', '还能再摸摸它。', '|']],
  ['45', [app('postcard', { note: '出门回来的明信片' }), app('friends', { note: '在外面交到的猫友' })], ['它们还会自己出门，', '去其他用户的小屋做客，', '和他们遇见的小猫，交成朋友，', '再给你带回一张明信片。']],

  // ———————— 第六章 · 各自远行 ————————
  ['c6', chapter('六 · 各自远行'), [], { min: 1.8, grade: 'late' }],
  ['46', photo('v1-empty', [0.5, 0.62, 1.15], [0.5, 0.62, 1.28]), ['后来，小痣和小黑，', '也去了我不知道的地方。'], { counter: { to: 2, line: 0 } }],
  ['47', [photo('cats/大老猫的新朋友.jpg'), vid('大老猫的新朋友.mp4', { in: 6 })], ['大老猫越来越常出门，', '在外面，也有了新朋友。']],
  ['48', [photo('cats/小白在思考.jpg'), photo('cats/小白在休息.jpg')], ['后山上，只剩下小白。', '它常常一个人坐在那儿，', '像在等谁。'], { counter: { to: 1, line: 0 } }],

  // ———————— 第七章 · 第一场雪 ————————
  ['c7', chapter('七 · 第一场雪'), [], { min: 1.8, grade: 'winter', amb: 0.5 }],
  ['49', ph('后山空镜（冬天）\n后期加飘雪'), ['今天，是降温的第一天。', '后山下了第一场雪。'], PRESENT],
  ['49b', ph('小白常待的地方，空着（冬天）\n后期加飘雪'), ['|', '小白，也走了。'], { ...PRESENT, counter: { to: 0, line: 0 } }],
  ['49c', ph('小白常待的地方，空着（冬天）\n后期加飘雪'), ['后山的猫，', '好像总是在变天的时候离开。'], PRESENT],
  ['50', ph('喂食的碗，碗里有粮（冬天）'), ['#碗里的粮，还是满的。'], PRESENT],
  ['51', ph('你站在后山的背影（冬天）'), ['后山，空了。', '|', '|'], PRESENT],

  // ———————— 倒带 ————————
  ['R1', black, ['如果时间能倒着走——'], { trans: 'cut', amb: 0, rewind: true, sfx: [[0.4, '倒带', 0.9]], counter: null }],
  ['R2', photo('cats/小白在思考.jpg', [0.5, 0.55, 1.35], [0.5, 0.55, 1]), [], { min: 1.8, rewind: true, snow: 'up', counter: 1, trans: 'fast' }],
  ['R3', vid('大老猫的新朋友.mp4', { in: 6, reverse: true }), [], { min: 2, rewind: true, counter: 2, trans: 'fast' }],
  ['R4', [{ t: 'text', text: '小花得了猫瘟。', reverse: true }, vid('小白和小花一起在树上玩.mp4', { in: 2, reverse: true })], [], { min: 2.8, rewind: true, counter: 4, trans: 'fast' }],
  ['R5', photo('cats/小痣.jpg', [0.45, 0.72, 1.3], [0.45, 0.72, 1]), [], { min: 1.8, rewind: true, rainfx: 'up', counter: 4, trans: 'fast' }],
  ['R6', photo('cats/小小白和小小黑.jpg', [0.52, 0.42, 2.2], [0.52, 0.42, 1.6]), [], { min: 2, rewind: true, ungrey: true, counter: 6, trans: 'fast' }],
  ['R7', fade('v1-empty', 'v1-end', { at: 0.4, dur: 2.2 }), [], { min: 4.4, bars: 'retract', grade: 'summer', counter: 6, trans: 'fast' }],

  // ———————— 尾声 · 全家福 ————————
  ['52', photo('mountain', [0.5, 0.62, 1.2], [0.5, 0.55, 1]), ['小程序里的那座后山，', '就是照着这张照片画的。'], { present: true, trans: 'dissolve', counter: null, amb: 0.6 }],
  ['53', [fade('mountain', 'mountain-empty', { at: 2.4, dur: 2.4 }), app('room-0', { note: '小程序里的后山小屋' })], ['画的时候，', '我把照片里的猫，一只只擦掉了。', '|', '今天，我想把它们，一只只放回去。'], { present: true, w: [1.7, 1] }],
  ['54', { t: 'family' }, ['大老猫。', '小痣，小黑，小白。', '雨里没回来的，小小白和小小黑。', '小花。', '还有偷饭的日本猫，', '大黄狗，', '和来查岗的老母鸡。', '|', '来，看镜头。'], { present: true, grade: 'warm', counter: 10, sfx: [[-0.35, '快门', 1]] }],
  ['55', { t: 'family', frozen: true }, [], { present: true, trans: 'cut', min: 3.8 }],
  ['56', ph('后山空镜（冬天，傍晚）\n后期加飘雪'), ['第一场雪落下来，', '冬天，就真的来了。'], { ...PRESENT, counter: null, trans: 'dissolve' }],
  ['57', photo('mountain', [0.5, 0.5, 1], [0.5, 0.5, 1.1]), ['可冬天来了，', '春天，也就不远了。', '等山上的草绿了，', '也许某个傍晚，', '饭盆边，又会多出一只猫。', '|', '到那时候，我们还会遇见。'], { present: true, grade: 'warm', trans: 'dissolve' }],
  ['57b', ph('冬天的饭盆（固定机位）\n碗里放着粮'), [], { ...PRESENT, trans: 'cut', min: 7.5, amb: 0.35, sfx: [[0.8, '敲碗_两下', 1], [5.2, MEOW, 0.55]] }],
  ['57c', black, ['#春天见。'], { trans: 'cut', min: 3.8, amb: 0 }],
  ['58', {
    t: 'credits',
    items: [
      { name: '大老猫', real: 'cats/年轻的大老猫.jpg', crop: [0.53, 0.47, 3.2], cartoon: 'avatar-lao' },
      { name: '小小白', real: 'cats/小小白和小小黑.jpg', crop: [0.49, 0.37, 4.5], cartoon: 'avatar-xxb' },
      { name: '小小黑', real: 'cats/小小白和小小黑.jpg', crop: [0.56, 0.37, 4.5], cartoon: 'avatar-xxh' },
      { name: '小痣', real: 'cats/休息的小痣.jpg', crop: [0.55, 0.5, 2.4], cartoon: 'avatar-zhi' },
      { name: '小黑', real: 'cats/小黑偷看.jpg', crop: [0.5, 0.5, 2.4], cartoon: 'avatar-hei' },
      { name: '小白', real: 'cats/小白在思考.jpg', crop: [0.5, 0.56, 1.35], cartoon: 'avatar-bai' },
      { name: '小花', real: 'cats/开心的小花.jpg', crop: [0.5, 0.45, 1.35], cartoon: 'avatar-hua' },
      { name: '日本猫', real: 'cats/日本猫开始侦查.png', crop: [0.5, 0.5, 1], cartoon: 'avatar-riben' },
      { name: '大黄狗', real: { vid: '大黄狗偷饭.mp4', at: 1.5 }, crop: [0.42, 0.55, 3.2], cartoon: 'avatar-dog' },
      { name: '老母鸡', real: { vid: '老母鸡也来找东西吃.mp4', at: 3 }, crop: [0.45, 0.55, 2.6], cartoon: 'avatar-hen' }
    ]
  }, ['#谢谢你们，来过我家后山。'], { min: 26, trans: 'fade', grade: 'none' }],
  ['end', black, [], { min: 2.5, trans: 'fade' }]
]

// 口播稿里的章节：从哪个镜号开始
const CHAPTERS = [
  ['0', '序章 · 山空了'], ['c1', '第一章 · 大老猫'], ['c2', '第二章 · 雨'], ['c3', '第三章 · 饭盆保卫战'], ['c4', '第四章 · 小花'],
  ['c5', '第五章 · 遇见小花猫'], ['c6', '第六章 · 各自远行'], ['c7', '第七章 · 第一场雪'], ['R1', '倒带'], ['52', '尾声 · 全家福']
]

// 配乐：从哪个镜号开始换成哪种段落
// silent 静音 / intro 零星几个音 / gentle 温柔 / rain 稀疏低沉 / lift 情绪抬起来 / light 轻快
// tender 柔软 / hope 回暖 / sparse 只剩几个音 / finale 最饱满 / resolve 收尾
const MUSIC = [
  ['0', 'silent'], ['4', 'intro'], ['c1', 'gentle'], ['c2', 'rain'], ['17', 'lift'], ['c3', 'light'], ['c4', 'tender'],
  ['34', 'silent'], ['c5', 'hope'], ['c6', 'sparse'], ['c7', 'silent'], ['52', 'finale'], ['56', 'sparse'], ['57', 'finale'],
  ['57b', 'silent'], ['58', 'resolve']
]

const SETTINGS = {
  name: '后山的猫',
  mark: '样片 · 占位画面待替换', // 右上角小字，不想要就改成 ''
  musicVolume: 0.45, // 样片里配乐的音量
  videoKbps: 2000 // 样片码率（千比特/秒）：越大越清楚、文件越大；GitHub 单个文件不能超过 100 MB
}
