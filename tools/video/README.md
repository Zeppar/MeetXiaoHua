# 视频生成脚本（《后山的猫》）

用分镜文件生成竖屏样片（带字幕、配乐、风声雨声、音效）和剪映素材包。

## 常用命令（在项目根目录运行）

| 命令 | 做什么 | 大概多久 |
|---|---|---|
| `node tools/video/make.js 样片` | 完整版：`后山的猫-样片.mp4`（带合成配乐）、`-样片-无配乐.mp4`、`-配乐提示表.txt` | 20~30 分钟 |
| `node tools/video/make.js 精华版` | 精华版（约 105 秒）：同样带配乐 / 无配乐两份，加配乐提示表；选哪些镜头在 `storyboard.js` 的 `HIGHLIGHT` | 5 分钟 |
| `node tools/video/make.js 预览 120` | 只截第 120 秒的一帧看排版（逗号隔开可以截多帧），存到 `tools/video/build/stills/` | 1 分钟 |
| `node tools/video/make.js 素材包` | 出剪映素材包：每个镜头一段视频、配乐、环境音、字幕、口播稿 | 20 分钟以上 |
| `node tools/video/make.js 截图` | 小程序界面变了，重新截视频里用的小程序画面 | 2 分钟 |

需要：Node、Python（numpy、scipy、Pillow）、Chrome。中间文件在 `tools/video/build/`，不进 git。

## 换图（不用改代码）

把照片或视频按镜号命名，放进 `video-drafts/补拍/`，再运行 `node tools/video/make.js 样片`：

- `镜2.jpg` → 换掉镜 2；`镜49.mp4` → 换掉镜 49（iPhone 拍的视频直接放）
- `镜12-1.jpg`、`镜12-2.jpg` → 一个镜头放几张，按顺序播放

换上的素材保留这一镜原来的字幕、调色、飘雪、音效。删掉文件再运行一次就恢复。每一镜要拍什么见 `video-drafts/补拍/怎么换图.txt` 和 `video-drafts/分镜v3.html`。

## 改分镜

主要改 `storyboard.js`，文件开头写了所有写法：

- **台词**：每个镜头的第三项；`'#'` 开头只上字幕不念，`'|'` 是停顿。镜头时长按字数自动算。
- **画面**：`photo('cats/xx.jpg')` 照片，`vid('xx.mp4', { in: 3 })` 视频，`ph('说明')` 占位，`fade('图A', '图B')` 渐变。
- **手法**：`grade` 调色（盛夏 / 初秋 / 深秋 / 冬天 / 回暖），`snow` 飘雪，`rainfx` 下雨，`freeze` 定格人物卡，`rewind` 倒带，`counter` 左上角计数，`sfx` 音效。
- **配乐段落**：`MUSIC`（精华版是 `HIGHLIGHT_MUSIC`）；和弦、速度在 `music.py`。合成配乐只是占位，正式配乐建议用「无配乐」那份样片在剪映里加，照配乐提示表起落。
- **字幕关键词**：台词里写 `**七只猫**`，字幕里这几个字放大、变橙色。
- **视频原声**：默认压低保留（`SETTINGS.origVolume`），某一镜不要就写 `orig: 0`。
- **猫的卡通形象**：`avatars.js`（全家福和片尾用）、`app-shots.js`（小程序画面用）。

改完先用 `预览` 看几帧，满意了再出整条样片。

## 文件

| 文件 | 作用 |
|---|---|
| `storyboard.js` | 分镜、台词、手法、配乐段落、章节，**主要改这个** |
| `make.js` | 一键生成的入口 |
| `page/video.html` | 画面怎么画、怎么编码（画幅、调色、雪雨、定格、倒带、全家福、片尾） |
| `page/frames.html` | 把用到的视频逐帧抽出来（倒放靠它） |
| `page/replace-apply.js` | 换图：按镜号用 `video-drafts/补拍/` 里的素材替换画面 |
| `app-shots.js` | 用小程序的真实页面代码渲染视频里的小程序画面 |
| `avatars.js` | 生成全家福和片尾用的卡通形象（大黄狗、老母鸡在 `assets/`） |
| `music.py` | 原创配乐（程序合成的钢琴，没有版权问题） |
| `decat.py` | 把猫从照片里 P 掉，做空镜 |
| `winter.py` | 把 P 掉猫的空镜转成冷色素描（「现在」的画面），另外拼小花的手机相册；结果在 `video-drafts/空镜/` |
| `crop.py`、`server.js`、`page/m4a.html`、`page/mp4mux.js` | 截图裁边、本地服务、音频转码、MP4 封装 |
| `导入剪映说明.txt` | 素材包里那份说明的模板 |

## 素材在哪

- 真实照片和视频：`video-drafts/Cats/`
- 音效（敲碗、倒带、快门、候选猫叫）：`video-drafts/声音/`；结尾用哪声猫叫，改 `storyboard.js` 里的 `MEOW`
- P 掉猫的空镜：`video-drafts/空镜/`
- 补拍：`video-drafts/补拍/`

## 注意

- iPhone 拍的视频是 HEVC 格式，抽帧时要用显卡解码，`make.js` 会自动打开。
- 小程序画面是用 `miniprogram/` 里的页面代码现场渲染的，小程序界面改了，运行 `截图` 会跟着变。
