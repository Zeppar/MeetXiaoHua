/**
 * 订阅消息模板 ID（小程序后台 → 订阅消息里选好后填这里）。
 * 要和云函数环境变量 SUBSCRIBE_TPL_CAT_HOME / SUBSCRIBE_TPL_VISITOR 填同样的 ID，
 * 字段对应关系见 cloudfunctions/api/subscribe-config.js。
 * 留空时不弹授权、也不显示「提醒我」按钮。
 */
module.exports = {
  cat_home: '',
  visitor: ''
}
