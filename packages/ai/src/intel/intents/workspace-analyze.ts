import type { IntelIntentDefinition } from '../types';

export const workspaceAnalyzeIntent: IntelIntentDefinition = {
  id: 'workspace.analyze',
  label: '工作区分析',
  requiredScopes: ['workspace'],
  systemDirective: 'Analyze workspace structure and content via agent tools.',
  buildUserMessage: ({ userText }) => userText,
};

export const workspaceEditIntent: IntelIntentDefinition = {
  id: 'workspace.edit',
  label: '工作区编辑',
  requiredScopes: ['workspace'],
  systemDirective: 'Modify workspace files via agent tools with user approval.',
  buildUserMessage: ({ userText }) => userText,
};

export const taskExecuteIntent: IntelIntentDefinition = {
  id: 'task.execute',
  label: 'Agent 任务',
  requiredScopes: ['workspace', 'document'],
  systemDirective: 'Execute multi-step agent task on workspace or document context.',
  buildUserMessage: ({ userText }) => userText,
};
