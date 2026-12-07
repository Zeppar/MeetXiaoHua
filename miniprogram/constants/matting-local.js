/**
 * 本机 rembg 连接参数（仅开发者工具）
 * 拍照页选「rembg」或「精抠」时走这里
 * 需本机 7000/7001 在跑，并勾选不校验合法域名
 */
module.exports = {
  BASE_URL: 'http://127.0.0.1:7001',
  // 先用 u2netp 粗抠（1 秒内出预览），再后台用 BiRefNet 精修（白猫/浅底更稳）；
  // REFINE_MODEL 留空或与 MODEL 相同 = 只跑一次
  MODEL: 'u2netp',
  REFINE_MODEL: 'birefnet-general-lite',
  // alpha matting 在 CPU 上很慢，且对「整脚切掉」帮助有限 → 关掉提速
  ALPHA: false,
  WHITE_BORDER: true
}
