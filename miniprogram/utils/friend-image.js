const { avatarUri } = require('./cat-avatar')
const { STORY_CATS } = require('./cat-friends')

/** 没有照片（或照片失效）时的形象：按毛色画的分身，再不行用默认小猫 */
function friendFallback(friend) {
  return avatarUri(friend && friend.coat) || '/assets/art/cat-sit.svg'
}

/** 猫友头像：故事角色固定用自己的毛色画，真实的猫用它的贴纸 */
function friendImage(friend) {
  if (!friend) return ''
  const story = STORY_CATS.find((cat) => cat.cardId === friend.cardId)
  return story ? friendFallback(story) : friend.image || friendFallback(friend)
}

module.exports = { friendImage, friendFallback }
