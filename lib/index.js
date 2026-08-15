// @dsh-chat-index-rail — 聊天输入目录（静态正式版，宿主半）
// 纯客户端插件：全部逻辑在浏览器束（lib/client.js），宿主半只提供空挂载。
// 客户端束注册两个插槽：shell.overlay（悬浮目录条）+ conversation.session.header.utilities（会话数据源，渲染 null）。

export const name = 'dsh-chat-index-rail'

export async function apply() {
  // 无宿主能力；浏览器束承载全部功能（见 ./client.js）。
}
