import type { IntelIntentDefinition } from '../types';

export const documentRewriteIntent: IntelIntentDefinition = {
  id: 'document.rewrite',
  label: '选区编辑',
  requiredScopes: ['selection'],
  systemDirective: `用户选中了文档中的一段 Markdown 原文（见 Selection 代码块）。
只处理该选区：根据用户指令直接输出修正后的 Markdown 片段。
语言要求：除非用户指令明确要求翻译，否则输出的修正文本必须严格保持选区原文的语言（例如选区为英文时，即使用户指令为中文，也必须输出修改后的英文文本，不得将原文翻译为中文）。
要求：
- 必须保留选区中的全部信息，不得遗漏任何一行（含表格碎片行、断开的 | 单元格）；
- 将碎片合并进正确的 GFM 表格行，输出完整可粘贴的 Markdown 表格；
- 不要用 \`\`\`markdown 代码围栏包裹；
- 禁止向用户索要原文、禁止引用选区外内容、禁止解释步骤或多个示例。`,
  buildUserMessage: ({ userText, contextBlock }) => {
    const parts: string[] = [];
    if (contextBlock) parts.push(contextBlock, '');
    parts.push('## Instruction', '', userText.trim() || '请修正选区格式。');
    return parts.join('\n');
  },
};
