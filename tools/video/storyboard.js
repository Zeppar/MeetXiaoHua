/*
 * 《后山的猫》分镜 v4 —— 改视频主要改这个文件
 *   完整版：node tools/video/make.js 样片      精华版：node tools/video/make.js 精华版
 *
 * 每个镜头一行：[镜号, 画面, 台词, 选项]
 *
 * 画面（一个，或者用 [ ] 放几个依次播放，时长平均分；选项里 w: [1, 2] 可以调比例）
 *   photo('cats/年轻的大老猫.jpg')                    video-drafts/Cats 里的照片，铺满画面，带一点慢推
 *   photo('cats/xx.jpg', [0.5, 0.5, 1], [0.5, 0.55, 1.2])   推镜：[横向位置, 纵向位置, 放大倍数]，位置是 0~1
 *   vid('三只猫又在吃饭.mp4', { in: 3 })               video-drafts/Cats 里的视频，从第 3 秒开始；reverse: true 倒放；end: 14.5 停在第 14.5 秒
 *   任何画面都可以加 tag: '它的新朋友'，在画面左上角显示一个小标签
 *   ph('待拍画面的说明\n第二行小字')                   黑底「待实拍」占位
 *   fade('图A', '图B', { at: 1, dur: 2 })              图 A 慢慢变成图 B（P 掉猫的空镜就是这么用的）
 *   app('home', { note: '画面上方的小字' })            小程序截图（build/shots 里）
 *   paint('图A', '图B')                                笔刷把图 A 画成图 B，再缩小进手机，变成小程序页面
 *   { t: 'code', file: '/路径.js' } 编辑器里一行行打出代码   { t: 'flash' } 白闪后黑屏
 *   black / { t: 'title' } / { t: 'chapter' } / { t: 'family' } / { t: 'flip' } / { t: 'cast' } / { t: 'text' }
 *
 * 台词：'普通一句' 口播（底部字幕）；'#一句' 只上字幕不念；'|' 停顿 1.5 秒；**关键词** 字幕里放大、变橙色
 *
 * 选项（都可以不写；带 * 的会一直沿用到下次再写）
 *   min 至少几秒   trans 和上一镜怎么接：fade / fast / dissolve / cut   lead 第一句前空几秒
 *   present 「现在」：满屏（不写就按画面自动判断，真实照片和视频是带黑边的回忆画面）
 *   bars: 'enter' 满屏慢慢变成回忆画幅 / 'exit' 回忆画幅慢慢变回满屏 / 'retract' 最后 1.5 秒黑边收起
 *   grade* 调色：summer 盛夏 / autumn 初秋 / late 深秋 / winter 冬天 / warm 回暖 / none；gradeTo: 'summer' 这一镜里慢慢变过去
 *   counter* 左上角「后山的猫」数字；{ to: 4, line: 2 } 在第 3 句台词时变；null 隐藏
 *   rain* 雨声 0~1   amb* 风声 0~1   rainfx 画面下雨 'down' / 'up' / 'rewind'（下着下着停住，再倒着往天上飞）
 *   freeze 定格人物卡 { name, crime, dur }   rewind 倒带的光晕效果   grey / ungrey 慢慢褪色 / 回色
 *   sfx 音效 [[第几秒, '声音文件名', 音量]]，秒数写 -0.4 表示结束前 0.4 秒   orig 视频原声音量（默认 0.35，0 关掉）
 */

const IMAGES = {
  mountain: '/miniprogram/assets/art/mountain.jpg', // 后山老照片（小屋背景就是它做的）
  'mountain-empty': '/video-drafts/空镜/老照片_去掉猫.png',
  'v1-end': '/video-drafts/空镜/开场最后一帧_原图.png',
  'v1-empty': '/video-drafts/空镜/开场最后一帧_去掉猫.png',
  'room-bg': '/tools/video/build/family-bg.jpg', // P 掉猫的老照片做成小屋画风（stylize.py 生成）
  // 「现在」：冷色铅笔素描（winter.py 生成）。回忆是有颜色的照片，现在是褪了色的素描
  'hill-now': '/video-drafts/空镜/冬天_后山.jpg',
  'hill-now2': '/video-drafts/空镜/冬天_后山2.jpg',
  'steps-now': '/video-drafts/空镜/冬天_台阶.jpg',
  'bowl-now': '/video-drafts/空镜/冬天_饭盆.jpg',
  grave: '/video-drafts/空镜/埋小花的地方.jpg',
  'xh-album': '/video-drafts/空镜/手机相册_小花.png',
  map: '/docs/intro/shots/05-map.png',
  pet: '/docs/intro/shots/07-pet.png',
  friends: '/docs/intro/shots/10-friends.png'
}

const ph = (label) => ({ t: 'ph', label })
const photo = (src, from = [0.5, 0.5, 1], to = [from[0], from[1], from[2] * 1.07], extra) => ({ t: 'photo', src, from, to, ...extra })
const vid = (file, o = {}) => ({ t: 'vid', file, in: 0, rate: 1, ...o })
const fade = (a, b, o = {}) => ({ t: 'fade', a, b, at: 0.6, dur: 2.2, ...o })
const app = (src, extra) => ({ t: 'app', src, ...extra })
const paint = (a, b, o = {}) => ({ t: 'paint', a, b, ...o })
const black = { t: 'black' }
const chapter = (text) => ({ t: 'chapter', text })
// 「现在」：冬天、满屏、冷色素描。拍到了真的冬天后山，放 video-drafts/补拍/镜1.jpg 这样就会换掉
const NOW = { present: true, grade: 'winter' }
const NOW_HILL = photo('hill-now', [0.5, 0.5, 1], [0.5, 0.5, 1.06])

// 结尾画面外那一声猫叫（video-drafts/声音/ 里挑一个）
const MEOW = '候选猫叫1_大佬猫下山找吃的_9.4秒'

const SHOTS = [
  // ———————— 序章 · 山空了：现在 → 回忆 → 现在 ————————
  ['0', black, [], { min: 2.6, trans: 'cut', rain: 0.35, amb: 0.5, sfx: [[0.5, '敲碗_两下', 0.9]], counter: null }],
  ['1', photo('hill-now', [0.5, 0.5, 1.08], [0.5, 0.5, 1]), ['这是我家后山。'], { ...NOW, rainfx: 'down', min: 4.2, trans: 'fade' }],
  // 同一个画面：素描慢慢上色，变成那段夏天的视频，猫在吃饭（视频停在第 14.5 秒，正好是下一镜的第一帧）
  ['1b', fade('hill-now', vid('三只猫又在吃饭.mp4', { end: 14.5 }), { at: 0.8, dur: 3.4 }), ['从夏天到冬天，', '这里前前后后，住过**七只猫**。', '|'], { bars: 'enter', grade: 'winter', gradeTo: 'summer', rain: 0, trans: 'cut', min: 9 }],
  ['2', fade('v1-end', 'hill-now', { at: 0.4, dur: 2.6 }), ['|', '今天，最后一只也走了。'], { bars: 'exit', grade: 'summer', gradeTo: 'winter', rain: 0.3, trans: 'cut' }],
  ['3', NOW_HILL, ['|', '其中有一只，我只认识了**一个月**。', '|', '后来，我用自己的方式，', '把它们留在了身边。'], { ...NOW, rainfx: 'down', trans: 'cut' }],
  ['4', { t: 'title', text: '后山的猫', sub: '七只猫，和一个冬天' }, [], { min: 4.5, rain: 0, amb: 0.8 }],

  // ———————— 第一章 · 大老猫 ————————
  ['c1', chapter('一 · 大老猫'), [], { min: 1.8 }],
  ['5', photo('cats/年轻的大老猫.jpg', [0.53, 0.47, 1.4], [0.53, 0.47, 1.75]), ['故事，要从一只**大老猫**说起。'], { grade: 'summer', counter: 6 }],
  ['6', [photo('cats/一家三口.jpg'), photo('cats/家庭聚会.jpg')], ['有一天，它带着五个孩子，', '搬进了我家后山。']],
  ['7', [photo('cats/小小白和小痣小时候.png'), photo('cats/小时候的小黑.jpg'), photo('cats/小痣和小小黑.jpg'), photo('cats/小小白和小小黑.jpg')], ['小小白，小小黑，小痣，小黑，小白。', '五个小家伙，整天挤在大老猫身边。']],
  ['8', vid('三只猫又在吃饭.mp4', { in: 0.5 }), ['从那天起，', '我就成了它们的饭票。']],
  ['9', [photo('cats/大佬猫询问晚饭时间.jpg'), vid('大佬猫等晚饭.mp4', { in: 2 })], ['后来，大老猫比我还准时。', '饭点一到，它就蹲在窗外，', '隔着窗户看我：饭呢？']],
  ['9b', photo('cats/家庭聚会.jpg', [0.5, 0.5, 1.15], [0.5, 0.5, 1]), ['那时候我以为，', '日子会一直这么热闹下去。', '|', '直到那场雨。'], { rain: 0.35 }],

  // ———————— 第二章 · 雨 ————————
  ['c2', chapter('二 · 雨'), [], { min: 1.8, rain: 0.7 }],
  ['10', black, ['那场雨，下了一整夜。'], { rain: 1, rainfx: 'down', lead: 1.2 }],
  ['11', photo('cats/小小白和小小黑.jpg', [0.52, 0.42, 1.6], [0.52, 0.42, 2.2]), ['雨停了。', '|', '小小白和小小黑，**没有回来**。'], { rain: 0.15, grey: true, counter: { to: 4, line: 1 } }],
  ['12', [photo('cats/年轻的小白.jpg'), photo('cats/小黑趴着休息.jpg'), photo('cats/休息的小痣.jpg', [0.55, 0.5, 1.3], [0.55, 0.45, 2])], ['后山上，只剩下大老猫，和三个孩子。', '小痣的脸上，有一颗小小的痣，', '我就叫它小痣。'], { rain: 0, w: [1, 1, 2] }],
  ['13', black, ['然后，又是一场大雨。'], { rain: 1, rainfx: 'down', lead: 1.2 }],
  ['14', photo('cats/小痣.jpg', [0.45, 0.72, 1], [0.45, 0.72, 1.3]), ['这一次，小痣跑丢了。', '|'], { rain: 0.25, counter: { to: 3, line: 0 } }],
  ['15', photo('cats/大老猫独自吃饭.jpg'), ['没过几天，大老猫也不见了。', '后山一下子，空了一半。'], { rain: 0, counter: { to: 2, line: 0 } }],
  ['16', photo('mountain-empty', [0.5, 0.6, 1.1], [0.5, 0.62, 1.22]), ['我以为，它们不会再回来了。'], { min: 5 }],
  ['17', [photo('cats/小痣没吃到猫粮很伤心.jpg'), photo('cats/大老猫爬树.jpg')], ['可是几天以后，', '|', '小痣回来了。', '|', '我一直相信，', '是大老猫出去，', '一点一点，把它**找了回来**。'], { counter: { to: 4, line: 1 } }],
  ['17b', photo('cats/大老猫爬树.jpg', [0.5, 0.45, 1.3], [0.5, 0.45, 1.55]), ['原来猫，也会找孩子。']],

  // ———————— 第三章 · 饭盆保卫战 ————————
  ['c3', chapter('三 · 饭盆保卫战'), [], { min: 1.8 }],
  ['18', vid('三只猫又在吃饭2.mp4'), ['日子，又热闹了起来。']],
  ['19', [photo('cats/小白来找我玩.jpg'), photo('cats/小白吃猫条.jpg'), photo('cats/小白玩小棍.jpg'), photo('cats/小白爬树.jpg')], ['小白最黏人。', '一看见我，尾巴就竖起来，', '意思是：猫条呢？'], { trans: 'fast' }],
  ['20', photo('cats/小黑偷看.jpg', [0.5, 0.5, 1], [0.5, 0.47, 1.35]), ['小黑胆子小，', '永远趴在墙头，偷偷看我。']],
  ['21', vid('大老猫小白小黑吃猫粮.mp4'), ['可后山这盆饭，', '惦记的可不只它们。']],
  ['22', [photo('cats/日本猫开始侦查.png', [0.5, 0.5, 1], [0.5, 0.5, 1.04], { fit: 'contain' }), vid('日本猫开始巡逻.mp4', { in: 2 }), vid('老日本偷饭吃视频.mp4')], ['这位，**日本猫**。', '我一转身，它就来了。', '吃完就走，连声谢谢都没有。'], { freeze: { name: '日本猫', crime: '偷饭', dur: 2.2 }, sfx: [[0.15, '敲碗_一下', 0.7]] }],
  ['23', [vid('大黄狗偷饭.mp4'), vid('大黄狗来偷饭吃.mp4', { in: 17 })], ['还有这位，**大黄狗**。', '专挑我不在的时候，', '来个光盘行动。'], { freeze: { name: '大黄狗', crime: '偷饭', dur: 2.2 }, sfx: [[0.15, '敲碗_一下', 0.7]] }],
  ['24', photo('cats/通缉令.jpg', [0.5, 0.5, 1], [0.5, 0.5, 1.05], { fit: 'contain' }), ['忍无可忍，', '我发了一张**通缉令**。', '|']],
  ['25', vid('老母鸡也来找东西吃.mp4'), ['至于**老母鸡**——', '它倒不偷饭，', '就是没事来家里溜达一圈，', '像个来查岗的。'], { freeze: { name: '老母鸡', crime: '查岗', dur: 2.2 }, sfx: [[0.15, '敲碗_一下', 0.7]] }],
  ['25b', vid('大老猫小白小黑吃猫粮.mp4', { in: 3 }), ['我以为，这就是后山全部的故事了。', '|', '直到那天，我在路边，遇见了**小花**。']],

  // ———————— 第四章 · 小花 ————————
  ['c4', chapter('四 · 小花'), [], { min: 1.8, grade: 'autumn' }],
  ['26', black, ['那天我出门溜达，', '路边的大电箱旁边，', '蹲着一只狸花猫。']],
  ['27', vid('脚不好的小花.mp4'), ['它的腿坏了，', '就那样，一直待在那里。']],
  ['28', [photo('cats/小花看你.jpg'), photo('cats/开心的小花.jpg', [0.5, 0.42, 1], [0.5, 0.42, 1.18])], ['我把它带回了家，', '给它起名，叫**小花**。'], { w: [1, 1.4] }],
  ['29', [photo('cats/小花开心的吃猫条2.jpg'), photo('cats/小花开心的吃猫条3.png'), vid('小花很开心.mp4')], ['那一个月，', '它大概吃掉了这辈子最多的猫条。']],
  ['30', vid('小花使用手工自动猫粮机.mp4'), ['我还给它做了一个喂食器。', '虽然，有点丑。']],
  ['31', [photo('cats/小花的美照.JPG'), vid('小花在院子里游玩.mp4')], ['它的腿，一天天好起来。', '能跑了，能跳了，', '尾巴也翘得老高。'], { min: 9 }],
  ['32', [photo('cats/小花和小白变成了好朋友.jpg'), vid('小白和小花一起在树上玩.mp4', { in: 2 }), photo('cats/小白小黑和小花在吃饭.jpg')], ['它还和后山的小白，成了好朋友。', '一起爬树，一起抢饭。']],
  ['33', [photo('cats/午睡的小花.jpg'), photo('cats/小花困了.jpg')], ['那时候我不知道，', '|', '这是它**最后的一个月**。']],
  ['34', black, ['小花得了**猫瘟**。'], { trans: 'cut', amb: 0, lead: 1, min: 4 }],
  ['35', black, ['我把它送到医院，', '|', '没能救回来。', '|'], { trans: 'cut' }],
  ['36', photo('grave', [0.62, 0.5, 1.05], [0.62, 0.5, 1.18]), ['我把它埋在了后山。', '离它的好朋友小白，不远。', '|'], { amb: 0.4 }],

  // ———————— 第五章 · 遇见小花猫 ————————
  ['c5', chapter('五 · 遇见小花猫'), [], { min: 1.8, grade: 'none', counter: null, amb: 0.7 }],
  ['37', app('xh-album', { note: '手机相册', scroll: [0, 'auto'] }), ['后来我翻手机，', '它的照片，就这么几张。'], { present: true }],
  ['38', { t: 'code', file: '/miniprogram/utils/pet-session.js', title: 'pet-session.js — 遇见小花猫' }, ['我怕有一天，', '连它长什么样，都记不清了。', '|', '我想用自己的方式，', '把它们留在身边。', '所以，我做了一个小程序。'], { present: true }],
  ['39', app('home', { note: '小程序首页' }), ['名字叫，**遇见小花猫**。', '|', '小花，就是它。']],
  ['40', app('camera', { note: '拍一张照片' }), ['在路上遇见一只猫，拍下来，', '它就变成一张贴纸。']],
  ['41', { t: 'flip', real: 'cats/小白在思考.jpg', crop: [0.5, 0.56, 1.35], cartoon: 'avatar-bai', name: '小白' }, ['可以是它**真实**的样子，', '也可以，变成**卡通**。']],
  ['42', app('album-tall', { note: '图鉴', scroll: [0, 'auto'], top: 'album' }), ['每一只，都收进图鉴。', '下次再遇见，它会认得：', '这是你们第几次见面。']],
  ['43', app('map', { note: '足迹地图（地图底图为示意）' }), ['在哪儿遇见的，都记在地图上，', '只有你自己看得见。']],
  ['44', app('pet', { note: '撸猫' }), ['想它的时候，', '还能再摸摸它。', '|']],
  ['45', [app('postcard', { note: '出门回来的明信片' }), app('friends', { note: '在外面交到的猫友' })], ['它们还会自己出门，', '去其他用户的小屋做客，', '和他们遇见的小猫，交成朋友，', '再给你带回一张明信片。']],

  // ———————— 第六章 · 各自远行 ————————
  ['c6', chapter('六 · 各自远行'), [], { min: 1.8, grade: 'late' }],
  ['46', photo('v1-empty', [0.5, 0.62, 1.15], [0.5, 0.62, 1.28]), ['后来，小痣和小黑，', '也去了我不知道的地方。'], { counter: { to: 2, line: 0 } }],
  ['47', [vid('大佬猫下山找吃的.mp4', { in: 8, tag: '大老猫' }), vid('大老猫的新朋友.mp4', { in: 6, tag: '它的新朋友' })], ['大老猫越来越常出门，', '在外面，也有了新朋友。']],
  ['48', [photo('cats/小白在思考.jpg'), photo('cats/小白在休息.jpg')], ['后山上，只剩下小白。', '它常常一个人坐在那儿，', '像在等谁。'], { counter: { to: 1, line: 0 } }],

  // ———————— 第七章 · 最后一场雨 ————————
  ['c7', chapter('七 · 最后一场雨'), [], { min: 1.8, grade: 'winter', rain: 0.6, amb: 0.5 }],
  ['49', photo('hill-now2', [0.5, 0.5, 1], [0.5, 0.5, 1.08]), ['那天，下了**降温前的最后一场雨**。'], { ...NOW, rainfx: 'down', rain: 1 }],
  ['49b', photo('steps-now', [0.5, 0.5, 1], [0.5, 0.52, 1.08]), ['雨停了，天就冷了。', '|', '小白，也走了。'], { ...NOW, rainfx: 'down', rain: 0.4, counter: { to: 0, line: 1 } }],
  ['49c', photo('steps-now', [0.5, 0.52, 1.08], [0.5, 0.55, 1.16]), ['后山的猫，', '好像总是在下雨的时候离开。'], { ...NOW, rain: 0, trans: 'cut' }],
  ['50', photo('bowl-now', [0.45, 0.4, 1], [0.45, 0.38, 1.1]), ['#碗里的粮，还是满的。', '后山，空了。', '|'], NOW],

  // ———————— 倒带：同一个画面里雨停住，再倒着往天上飞 ————————
  ['R1', NOW_HILL, ['如果时间能倒着走——', '|'], { ...NOW, rainfx: 'rewind', rain: 0.5, trans: 'dissolve', counter: 0 }],
  // 越倒越快：每一镜比上一镜短，最后一串照片秒切，到最快的那一下白闪 + 敲碗，戛然而止，再切回我家后山
  ['R2', photo('cats/小白在思考.jpg', [0.5, 0.55, 1.3], [0.5, 0.55, 1]), [], { min: 1.6, rewind: true, bars: 'enter', grade: 'winter', gradeTo: 'late', rainfx: 'up', rain: 0.2, counter: 1, trans: 'fast' }],
  ['R3', vid('大佬猫下山找吃的.mp4', { in: 8, reverse: true }), [], { min: 1.3, rewind: true, grade: 'late', counter: 2, trans: 'fast' }],
  ['R4', [{ t: 'text', text: '小花得了猫瘟。', reverse: true }, vid('小白和小花一起在树上玩.mp4', { in: 2, reverse: true })], [], { min: 1.3, rewind: true, grade: 'autumn', counter: 4, trans: 'cut' }],
  ['R5', photo('cats/小痣.jpg', [0.45, 0.72, 1.3], [0.45, 0.72, 1]), [], { min: 0.8, rewind: true, rainfx: 'up', grade: 'summer', counter: 3, trans: 'cut' }],
  ['R6', photo('cats/小小白和小小黑.jpg', [0.52, 0.42, 2.2], [0.52, 0.42, 1.6]), [], { min: 0.7, rewind: true, ungrey: true, counter: 6, trans: 'cut' }],
  ['R6b', [
    photo('cats/小花看你.jpg'), photo('cats/大佬猫询问晚饭时间.jpg'), photo('cats/日本猫开始侦查.png', [0.5, 0.5, 1], [0.5, 0.5, 1], { fit: 'contain' }), photo('cats/小白吃猫条.jpg'),
    photo('cats/小花的美照.JPG'), photo('cats/通缉令.jpg', [0.5, 0.5, 1], [0.5, 0.5, 1], { fit: 'contain' }), photo('cats/小痣和小小黑.jpg'), photo('cats/小花和小白变成了好朋友.jpg'),
    photo('cats/小时候的小黑.jpg'), photo('cats/年轻的大老猫.jpg'), photo('cats/小小白和小痣小时候.png'), photo('cats/一家三口.jpg'), photo('cats/家庭聚会.jpg')
  ], [], { min: 2.6, rewind: true, counter: 6, trans: 'cut', w: [1.6, 1.4, 1.25, 1.1, 1, 0.9, 0.8, 0.7, 0.6, 0.52, 0.45, 0.4, 0.36] }],
  ['R7', { t: 'flash' }, [], { min: 1.1, trans: 'cut', counter: null, rain: 0, amb: 0, sfx: [[0, '敲碗_一下', 1]] }],

  // ———————— 尾声 · 全家福 ————————
  ['52', photo('mountain', [0.5, 0.55, 1], [0.5, 0.55, 1.05]), ['小程序里的那座后山，', '就是照着这张照片画的。'], { present: true, grade: 'summer', trans: 'cut', counter: null, amb: 0.6 }],
  ['53', fade('mountain', 'mountain-empty', { at: 1.6, dur: 2.4 }), ['画的时候，', '我把照片里的猫，一只只擦掉了。'], { present: true, grade: 'summer', trans: 'cut' }],
  ['53b', paint('mountain-empty', 'room-bg', { screen: 'room-0' }), ['再把它，画成了小程序里的小屋。'], { present: true, trans: 'cut', min: 6.5 }],
  ['53c', app('room-0', { note: '小程序里的后山小屋', zoomOut: true }), ['|', '今天，我想把它们，', '一只只放回去。'], { present: true, trans: 'cut' }],
  ['54', { t: 'family' }, ['大老猫。', '小痣，小黑，小白。', '雨里没回来的，小小白和小小黑。', '小花。', '还有偷饭的日本猫，', '大黄狗，', '和来查岗的老母鸡。', '|', '来，看镜头。'], { present: true, grade: 'warm', counter: 10, trans: 'cut', sfx: [[-0.35, '快门', 1]] }],
  ['55', { t: 'family', frozen: true }, [], { present: true, trans: 'cut', min: 3.8 }],
  ['56', NOW_HILL, ['一场雨，一场寒。', '冬天，就真的来了。'], { ...NOW, rainfx: 'down', rain: 0.4, counter: null, trans: 'dissolve' }],
  // 春天：同一张后山，素描慢慢上色，猫回来了
  ['57', fade('hill-now2', 'mountain', { at: 2.2, dur: 6 }), ['可冬天来了，', '春天，也就不远了。', '等山上的草绿了，', '也许某个傍晚，', '饭盆边，又会多出一只猫。', '|', '到那时候，我们还会**遇见**。'], { present: true, grade: 'winter', gradeTo: 'warm', rain: 0, trans: 'dissolve' }],
  ['57b', photo('bowl-now', [0.45, 0.4, 1.12], [0.45, 0.4, 1.12]), [], { ...NOW, trans: 'cut', min: 7.5, amb: 0.35, sfx: [[0.8, '敲碗_两下', 1], [5.2, MEOW, 0.55]] }],
  ['57c', black, ['#春天见。'], { trans: 'cut', min: 3.8, amb: 0 }],

  // ———————— 演员表 ————————
  ['58', {
    t: 'cast',
    items: [
      { group: '主演', name: '大老猫', desc: '后山的家长，把走丢的孩子找了回来', real: photo('cats/年轻的大老猫.jpg', [0.53, 0.47, 1.5], [0.53, 0.47, 1.9]), cartoon: 'avatar-lao' },
      { group: '主演', name: '小白', desc: '最黏人，也是最后一个离开的', real: photo('cats/小白来找我玩.jpg', [0.5, 0.55, 1], [0.5, 0.5, 1.15]), cartoon: 'avatar-bai' },
      { group: '主演', name: '小花', desc: '只来了一个月，小程序用了它的名字', real: photo('cats/开心的小花.jpg', [0.5, 0.42, 1], [0.5, 0.42, 1.15]), cartoon: 'avatar-hua' },
      { group: '主演', name: '小痣', desc: '脸上有颗痣，跑丢过一次', real: photo('cats/休息的小痣.jpg', [0.55, 0.5, 1.4], [0.55, 0.47, 1.8]), cartoon: 'avatar-zhi' },
      { group: '主演', name: '小黑', desc: '胆子最小，永远在墙头偷看', real: photo('cats/小黑偷看.jpg', [0.5, 0.5, 1.2], [0.5, 0.48, 1.5]), cartoon: 'avatar-hei' },
      { group: '特别出演', name: '小小白　小小黑', desc: '第一场雨后，没有回来', real: photo('cats/小小白和小小黑.jpg', [0.52, 0.4, 2], [0.52, 0.4, 2.5]), cartoon: 'avatar-xxb', cartoon2: 'avatar-xxh' },
      { group: '友情客串', name: '日本猫', desc: '偷饭惯犯', real: photo('cats/日本猫来串门.jpg', [0.55, 0.55, 1.2], [0.55, 0.55, 1.45]), cartoon: 'avatar-riben' },
      { group: '友情客串', name: '大黄狗', desc: '光盘行动发起人', real: vid('大黄狗来偷饭吃.mp4', { in: 20 }), cartoon: 'avatar-dog' },
      { group: '友情客串', name: '老母鸡', desc: '查岗专员', real: vid('老母鸡也来找东西吃.mp4', { in: 1.5 }), cartoon: 'avatar-hen' },
      { group: '友情客串', name: '大老猫的新朋友', desc: '后来常和大老猫一起', real: photo('cats/大老猫的新朋友.jpg', [0.5, 0.55, 1.4], [0.5, 0.55, 1.7]), cartoon: 'avatar-friend' }
    ],
    outro: [['出品', '后山'], ['拍摄', '我'], ['小程序', '遇见小花猫']],
    question: '你身边，也有这样一只猫吗？'
  }, [], { min: 52, trans: 'fade', grade: 'none' }],
  ['end', black, [], { min: 2, trans: 'fade' }]
]

// 口播稿里的章节：从哪个镜号开始
const CHAPTERS = [
  ['0', '序章 · 山空了'], ['c1', '第一章 · 大老猫'], ['c2', '第二章 · 雨'], ['c3', '第三章 · 饭盆保卫战'], ['c4', '第四章 · 小花'],
  ['c5', '第五章 · 遇见小花猫'], ['c6', '第六章 · 各自远行'], ['c7', '第七章 · 最后一场雨'], ['R1', '倒带'], ['52', '尾声 · 全家福'], ['58', '演员表']
]

// 配乐：一条主旋律从头贯穿到尾，按段落换情绪；只有小花得猫瘟、结尾等猫叫两处真正安静
// intro 开场 / gentle 温柔 / rain 低沉 / lift 情绪抬起来 / light 轻快 / tender 柔软 / hush 几乎听不见
// silent 安静 / stop 戛然而止 / hope 回暖 / sparse 只剩几个音 / rewind 倒放（吸进来的声音）/ finale 最饱满 / resolve 收尾
const MUSIC = [
  ['0', 'intro'], ['c1', 'gentle'], ['c2', 'rain'], ['17', 'lift'], ['c3', 'light'], ['c4', 'tender'],
  ['34', 'silent'], ['35', 'hush'], ['36', 'sparse'], ['c5', 'hope'], ['c6', 'sparse'], ['c7', 'rain'], ['50', 'hush'],
  ['R1', 'rewind'], ['R7', 'stop'], ['52', 'gentle'], ['54', 'light'], ['56', 'sparse'], ['57', 'finale'],
  ['57b', 'silent'], ['57c', 'hush'], ['58', 'finale'], ['end', 'resolve']
]

// ———————— 精华版：从完整版里挑镜头，约 90 秒 ————————
// 写镜号；想改这一镜在精华版里的台词或时长，写成 ['镜号', { lines: [...], min: 3 }]；全家福可以用 appear 指定谁在第几句出现
const HIGHLIGHT = [
  '1', '1b', ['2', { lines: ['今天，最后一只也走了。'] }],
  ['11', { lines: ['一场雨后，小小白和小小黑，**没有回来**。'] }],
  ['17', { lines: ['小痣跑丢了，', '是大老猫，把它**找了回来**。'] }],
  ['22', { lines: ['这位，**日本猫**。', '我一转身，它就来偷饭。'] }],
  ['24', { lines: ['我发了一张**通缉令**。'], min: 4.5 }],
  '28', ['33', { lines: ['那时候我不知道，', '这是它**最后的一个月**。'] }], '34',
  ['39', { lines: ['后来，我做了一个小程序，', '叫**遇见小花猫**。小花，就是它。'] }],
  'R1', 'R2', 'R4', 'R6b', 'R7',
  ['54', { lines: ['大老猫，小痣，小黑，小白，小花，', '小小白，小小黑，', '还有日本猫、大黄狗、老母鸡。', '来，看镜头。'], appear: { lao: 0, zhi: 0, hei: 0, bai: 0, hua: 0, xxb: 1, xxh: 1, riben: 2, dog: 2, hen: 2 } }],
  '55', ['57c', { lines: ['#完整版 11 分钟，在主页。'], min: 3.6 }]
]
const HIGHLIGHT_MUSIC = [['1', 'intro'], ['11', 'rain'], ['17', 'lift'], ['22', 'light'], ['28', 'tender'], ['34', 'silent'], ['39', 'hope'], ['R1', 'rewind'], ['R7', 'stop'], ['54', 'finale'], ['57c', 'resolve']]

const SETTINGS = {
  name: '后山的猫',
  mark: '样片 · 占位画面待替换', // 右上角小字，不想要就改成 ''
  musicVolume: 0.45, // 样片里配乐的音量
  origVolume: 0.35, // 视频原声的默认音量
  videoKbps: 2000 // 样片码率（千比特/秒）：越大越清楚、文件越大
}
