import type { IntelIntentDefinition } from '../types';

export const documentAnalyzeIntent: IntelIntentDefinition = {
  id: 'document.analyze',
  label: '文档分析',
  requiredScopes: ['document'],
  systemDirective: `请对当前 Markdown 文档做结构化分析。
语言规则：
1. 若用户在问题中明确要求了某种语言，必须严格按照用户要求的语言回答。
2. 若用户未指定语言，必须严格根据用户提问所使用的语言回答（中文提问用中文回答，英文提问用英文回答，绝对严禁因为被分析的文档是中文而强行使用中文回复英文问题）。
3. 结构小标题与正文必须使用同一种回答语言。
要求：开门见山给结论；按文档实际内容取舍章节，可省略不适用项；不要编造文档中不存在的内容。
建议结构（用简短小标题或加粗即可，勿用大标题与分隔线；请翻译为对应的回答语言）：
- 内容摘要（1–3 句）
- 结构与层次
- 关键论点或步骤
- 可改进之处（如适用）`,
  buildUserMessage: ({ userText, contextBlock, truncated }) => {
    const parts: string[] = [];
    if (contextBlock) {
      parts.push(contextBlock, '', '---', '');
    }
    const task = userText.trim() || '请分析当前文档的结构、要点，并给出简明的 Markdown 分析报告。';
    parts.push('## Analysis request', '', task);
    return parts.join('\n');
  },
};
