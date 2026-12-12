import type { IntelIntentDefinition } from '../types';

export const generalChatIntent: IntelIntentDefinition = {
  id: 'general.chat',
  label: '通用对话',
  requiredScopes: [],
  systemDirective: `帮助用户处理写作相关与一般性问题。直接作答，避免无关展开。
无需假设用户正在编辑某份特定文档，除非用户在消息中提供了内容。`,
  buildUserMessage: ({ userText }) => userText,
};
