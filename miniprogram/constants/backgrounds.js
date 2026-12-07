/**
 * 小屋背景解锁规则（按「一共遇见猫的次数」：建卡算一次，再遇见同一只再加一次）
 * image：整张场景图（户外场景），没有就用 colors 画墙 / 护墙板 / 地板；colors 也用作选择面板的色块和兜底
 * id 'default' 是默认小屋（新用户、没选过的老用户都用它）
 */
const BACKGROUNDS = [
  {
    id: 'default',
    name: '后山小屋',
    unlockEncounters: 0,
    // 后山实拍去掉猫、做成手绘风（scripts/make-room-backhill.py 生成）
    image: '/assets/art/room-backhill.jpg',
    // 户外：墙上的相框换成路边木牌，不摆窗户
    outdoor: true,
    colors: ['#a9c79a', '#d8ccb8', '#cdb89c']
  },
  {
    id: 'celadon',
    name: '青瓷小屋',
    unlockEncounters: 0,
    colors: ['#eaf3ee', '#dde8e0', '#cbb79a']
  },
  {
    id: 'warm_sun',
    name: '暖阳小屋',
    unlockEncounters: 3,
    colors: ['#fff3e0', '#ffe0b5', '#e8b86a']
  },
  {
    id: 'night_lamp',
    name: '夜灯小屋',
    unlockEncounters: 8,
    colors: ['#1b2430', '#2a3544', '#d4a35a']
  },
  {
    id: 'garden',
    name: '花园小屋',
    unlockEncounters: 15,
    colors: ['#e5f4e2', '#cfe8c8', '#8fbf7a']
  }
]

function getUnlockNeed(bg, encounterTotal) {
  const need = bg.unlockEncounters - encounterTotal
  return need > 0 ? need : 0
}

function isUnlocked(bg, encounterTotal) {
  return encounterTotal >= bg.unlockEncounters
}

/** 存着的背景 id 已不存在（下架 / 改名）时回到默认小屋 */
function resolveBgId(id) {
  return BACKGROUNDS.some((b) => b.id === id) ? id : 'default'
}

/** 户外场景（后山）：没有墙和窗 */
function isOutdoorBg(id) {
  const bg = BACKGROUNDS.find((b) => b.id === resolveBgId(id))
  return !!(bg && bg.outdoor)
}

module.exports = {
  BACKGROUNDS,
  resolveBgId,
  isOutdoorBg,
  getUnlockNeed,
  isUnlocked
}
