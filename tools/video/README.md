# 视频生成脚本（《后山的猫》）

用分镜文件生成竖屏样片（带字幕、配乐、风声雨声）和剪映素材包。

## 一键生成

在项目根目录运行：

```
node tools/video/make.js
```

全部重新生成约 5 分钟。生成结果：

- `video-drafts/后山的猫-样片.mp4`
- `video-drafts/后山的猫-剪映素材/`（49 段画面、配乐、环境音、字幕、口播稿、导入说明）

需要：Node、Python（numpy、scipy、Pillow）、Chrome。中间文件在 `tools/video/build/`，不进 git。

## 常见的修改

| 想改什么 | 改哪里 | 改完运行 |
|---|---|---|
| 台词、镜头顺序、时长、转场 | `storyboard.js` 的 `SHOTS` | `node tools/video/make.js 样片` |
| 用自己的照片换掉「待实拍」 | 照片放进 `photos/`，把那一镜的 `ph('…')` 换成 `photo('photos/文件名.jpg')` | `node tools/video/make.js 样片` |
| 雨声、风声 | `SHOTS` 里每镜的 `rain`、`amb` | `node tools/video/make.js 样片` |
| 配乐的段落起落 | `storyboard.js` 的 `MUSIC` | `node tools/video/make.js 样片` |
| 配乐的和弦、速度 | `music.py` 的 `PROG`、`BPM` | `node tools/video/make.js 样片` |
| 标题、右上角小字、配乐音量 | `storyboard.js` 的 `SETTINGS` | `node tools/video/make.js 样片` |
| 猫的名字、毛色、遇见次数 | `app-shots.js` 里「后山的猫」那一段 | `node tools/video/make.js` |
| 章节名（口播稿里用） | `storyboard.js` 的 `CHAPTERS` | `node tools/video/make.js 素材包` |

改完样片后想同步更新剪映素材包，再运行 `node tools/video/make.js 素材包`。

### 只看一帧

```
node tools/video/make.js 预览 120
```

截出第 120 秒的画面，存到 `tools/video/build/stills/`。多个时间用逗号隔开，如 `预览 5,60,120`。

### 照片的推镜

```js
photo('photos/后山.jpg', [0.5, 0.5, 1], [0.5, 0.55, 1.1])
```

两组数是开头和结尾的 `[横向位置, 纵向位置, 放大倍数]`，位置用 0 到 1 的比例（0.5 是正中）。上面这行的意思是：从整张图慢慢推近到稍微偏下的位置。只写图片不写数字，就是不动的整张图。

## 文件

| 文件 | 作用 |
|---|---|
| `storyboard.js` | 分镜、配乐段落、章节、输出设置，**主要改这个** |
| `make.js` | 一键生成的入口 |
| `app-shots.js` | 用小程序的真实页面代码渲染视频里的 App 截图 |
| `music.py` | 生成原创配乐（程序合成的钢琴，没有版权问题） |
| `crop.py` | 截图后裁边 |
| `page/video.html` | 渲染和编码视频的页面（由无头 Chrome 打开） |
| `page/m4a.html`、`page/mp4mux.js` | 音频转 m4a、MP4 封装 |
| `server.js` | 给 Chrome 提供文件、接收生成结果的本地服务 |
| `导入剪映说明.txt` | 素材包里那份说明的模板 |
| `assets/` | 拍照变贴纸那一镜用的贴纸 |
| `photos/` | 放你自己的照片 |

## 注意

- 实拍的**视频**不能放进脚本，脚本只支持照片。视频在剪映里用「替换片段」换。
- App 截图是用 `miniprogram/` 里的页面代码现场渲染的，小程序界面改了，重新运行 `make.js` 截图会跟着变。
- 足迹地图和撸猫两镜用的是 `docs/intro/shots/` 里的介绍页截图。
