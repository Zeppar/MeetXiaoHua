/**
 * 当前是否开发版（含微信开发者工具）。
 * 调试入口、耗时明细这类只给开发者看的东西用它控制；体验版 / 正式版一律隐藏。
 */
function isDevBuild() {
  try {
    const info = wx.getAccountInfoSync && wx.getAccountInfoSync()
    return !info || !info.miniProgram || info.miniProgram.envVersion === 'develop'
  } catch (e) {
    return false
  }
}

const OUTING_TEST_KEY = 'mxh_outing_test'

/** 出门测试模式：只在开发版有效，开关存在本机 */
function isOutingTest() {
  try {
    return isDevBuild() && !!wx.getStorageSync(OUTING_TEST_KEY)
  } catch (e) {
    return false
  }
}

function setOutingTest(on) {
  wx.setStorageSync(OUTING_TEST_KEY, on ? 1 : 0)
}

module.exports = { isDevBuild, isOutingTest, setOutingTest }
