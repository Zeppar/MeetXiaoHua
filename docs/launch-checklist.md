# 推广前上线清单

这份清单对应四件「推广前必须补」的事：召回提醒、数据埋点、抠图扛压、熟面孔识别。
每一项都是**代码已经写好，需要你在后台配一下**才生效。

## 1. 部署云函数

在微信开发者工具里对 `cloudfunctions/api` 右键 →「上传并部署：云端安装依赖」。

`config.json` 新增了：

- `subscribeMessage.send` 权限（发订阅消息）
- 定时触发器 `reminderTick`，每 10 分钟检查一次谁的提醒该发了。上传后到云开发控制台 → 云函数 → api → 触发器，确认它出现了

新集合 `events`（埋点）和 `reminders`（待发提醒）第一次用到时会自动建好。

### 建议加的数据库索引

云开发控制台 → 数据库：

| 集合 | 索引字段 | 用途 |
|---|---|---|
| `events` | `at` 降序 | 看板按时间筛选 |
| `reminders` | `status` + `createdAt` | 定时任务找待发提醒 |
| `cards` | `geo.lat` + `geo.lng` | 「还有 N 个人也认识它」按附近查 |

## 2. 订阅提醒：猫回家 / 有猫来串门

小程序是「用完即走」的，猫出门回来了用户也不知道。现在小屋里猫出门时，卡片上会出现「它回来时提醒我 ›」。

1. 小程序后台 → 功能 → 订阅消息 → 公共模板库，选两个**一次性**模板（名称 + 内容 + 时间三个字段）
2. 模板 ID 填两处，必须一致：
   - 云函数环境变量 `SUBSCRIBE_TPL_CAT_HOME`、`SUBSCRIBE_TPL_VISITOR`
   - `miniprogram/constants/subscribe.js`
3. 打开模板详情看关键词（`thing1`、`time3` 这类），改 `cloudfunctions/api/subscribe-config.js` 里 `fields` 的字段名
4. 体验版测试时给云函数加 `SUBSCRIBE_STATE=trial`，上线后删掉

模板 ID 留空时按钮不显示，不影响其他功能。

## 3. 埋点与看板

所有事件存在集合 `events`，只记行为，不记照片、地点、名字、备注。

| 事件 | 时机 | 属性 |
|---|---|---|
| `first_open` | 这台手机第一次打开 | |
| `app_open` | 每次进入前台 | `cats` 猫数，`firstCh` 首次渠道 |
| `camera_shot` | 拍照 / 选图 | `fromAlbum` |
| `matting_ok` / `matting_fail` | 抠图结束 | `ms` 耗时，`provider` / `code` |
| `matting_use_original` | 服务忙时选了「先用原图存下」 | `code` |
| `resticker_start` / `resticker_ok` / `resticker_fail` | 原图卡在猫卡详情里「补一张贴纸」 | `code`（失败时） |
| `card_saved` | 保存一只新猫 | `nth`，`fromAlbum`，`mattingFailed`，`hasGeo` |
| `reencounter` | 确认「是它」，再遇见 | |
| `release_recalled` | 送去流浪后 24 小时内叫回来 | `hoursLeft` |
| `pet_open` | 在小屋点「撸猫」进入撸猫场景 | — |
| `pet_done` | 把「呼噜」摸满一次 | `gained`（这次涨的亲密度），`grumps`（摸到不让碰的地方几次） |
| `card_deleted` | 在猫卡详情删除一张卡（只删自己这份） | `memorial`，`inRoom` |
| `reid_not_same` | 熟面孔弹窗里选了「添加新猫」（对候选说了「不是它」） | `count` 被否掉的候选数 |
| `room_unlocked` | 第二只猫，小屋解锁 | `cats` |
| `postcard_open` | 看到出门明信片 | `auto` |
| `share` | 分享 / 生成海报 | `kind`（card / invite / poster / postcard / timeline / reshare），`from` |
| `share_view` | 别人打开分享页 | `timeline` |
| `invite_accept` | 接受好友串门邀请 | |
| `subscribe` | 订阅提醒弹窗的结果 | `kind`，`accepted` |
| `acquaintance_seen` | 看到「还有 N 个人也认识它」 | `count` |

**看漏斗**：把自己的 openid 加进云函数环境变量 `ADMIN_OPENIDS`，然后在开发者工具控制台里运行：

```js
wx.cloud.callFunction({ name: 'api', data: { action: 'funnelStats', days: 7 } }).then(r => console.log(JSON.stringify(r.result, null, 2)))
```

返回三块：

- `funnel`：每一步走到的人数，`ofPrev` 是相对上一步的转化率
- `channels`：每个渠道带来多少人、多少人存下了第一只猫
- `retention`：新用户次日 / 7 日回访

## 4. 推广渠道参数

投放时在小程序链接或小程序码里带上 `ch`，看板就能分渠道统计：

- 链接：`pages/home/home?ch=xhs_0301`（小红书 3 月 1 日那篇）
- 小程序码：`scene` 填 `ch=dy_campus`

命名建议 `平台_内容`，只用字母、数字、下划线、横线，32 个字符以内。
一个人第一次带着渠道进来后，之后他自然打开也会算在这个渠道。
分享出去的链接会自动带 `ch=share_card` / `share_postcard` / `share_invite`，能看出多少新用户是靠分享来的。

## 5. 抠图扛压

推广时一条视频火了，自建 rembg 是第一个会倒的地方。现在的保护：

1. **rembg-server 排队上限** `REMBG_MAX_PENDING`（默认 6）：排满就回 503，不让请求排到超时
2. **云函数兜底**：rembg 忙、超时、连不上时，粗抠转给 `MATTING_OVERFLOW_PROVIDER`（默认：配了百度密钥就用百度）。
   **推广前一定要配好百度智能抠图的密钥**，否则没有兜底
3. **小程序兜底**：两边都失败时，失败页多了「先用原图存下」，这次相遇不会白拍
4. **压测**：`python scripts/matting-loadtest.py --url ... --image 猫.jpg --users 10 --requests 60`，详见 `docs/rembg-deploy.md`

另外记得看 `MATTING_DAILY_LIMIT`（每人每天抠图上限，默认 60）是否合适。

## 6. 熟面孔识别

- 云函数 `CAT_REID_ENABLED` 现在**默认开启**，前提是 rembg-server 配了 `CAT_REID_MODEL`
- 拍照查重时会顺便拿一下定位（只在已授权时），离它上次出现的地方近就放宽门槛，远就收紧
- 上线前用 `scripts/reid-eval.py` 在 30~50 只真猫的照片上跑一遍，按建议值改 `miniprogram/constants/reid.js`

## 7. 「还有 N 个人也认识它」

猫卡详情页会显示附近（约 1 千米）还有几位用户遇见过很像的猫，只给人数。
需要两边都有地点和照片特征，所以要先完成第 6 步；隐私政策里已经补了说明。
门槛在云函数 `index.js` 的 `ACQ_THRESHOLD`（0.84），比自己图鉴里查重更严，因为没有人工确认。

## 8. 新手期入口

- 「猫友」入口：有 3 只猫才出现（`miniprogram/utils/onboarding.js` 的 `SOCIAL_UNLOCK_CATS`）
- 「出门记录」入口：小屋解锁（2 只猫）后才出现
- 纪念模式**不加门槛**：很多人的第一张卡就是相册里已经离开的猫

## 9. 对比度

- 次要文字 `--color-muted` 从 `#9a8f84`（2.9:1）改成 `#7a6e63`，后又加深到 `#756a5f`（4.9:1）
- 橙色主按钮的文字从白色改成暖墨色 `#2b2622`（约 6:1）
- 最小字号 `--font-2xs` 从 20rpx 调到 22rpx

上线前在真机上翻一遍各页面，确认按钮和小字的观感没问题。
