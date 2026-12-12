import type { IntelIntentDefinition } from '../types';

export const documentAskIntent: IntelIntentDefinition = {
  id: 'document.ask',
  label: '文档问答',
  requiredScopes: ['document'],
  systemDirective: `用户正在 NexusNote 中编辑 Markdown 文档。基于提供的文档上下文直接回答问题。
优先引用文档中的具体内容；若上下文不足以回答，一句话说明缺失信息即可。不要铺垫或复述问题。
语言规则：
1. 若用户在问题中明确要求了某种语言，必须严格按照用户要求的语言回答。
2. 若用户未指定语言，必须严格根据用户提问所使用的语言回答（用户用中文提问就用中文回答，用户用英文提问就用英文回答，绝对严禁因为参考文档是其他语言而改变回答语言）。`,
  buildUserMessage: ({ userText, contextBlock, truncated }) => {
    const parts: string[] = [];
    if (contextBlock) {
      parts.push(contextBlock, '', '---', '');
    }
    parts.push('## Question', '', userText);
    return parts.join('\n');
  },
};
