import { invokeAgentTool } from './ipc-tools';
import { getLogger } from '@nexus-note/logger';
import type { ToolExecuteContext } from './types';

const log = getLogger('SubagentRunner');

const READ_TOOLS = ['list_dir', 'glob_files', 'grep_content', 'search_workspace', 'read_file'] as const;

/**
 * Read-only sub-agent: explores workspace to answer a delegated task without LLM round-trip.
 * Uses heuristic tool sequencing (list → grep/search → read).
 */
export async function runDelegateSubagent(task: string, ctx: ToolExecuteContext): Promise<string> {
  log.info('Subagent delegation started', { taskLen: task.length, sessionId: ctx.sessionId });
  const parts: string[] = [`## Sub-agent task\n${task}\n`];

  const listRes = await invokeAgentTool(
    'list_dir',
    { path: '.', recursive: true, maxDepth: 3 },
    ctx.sessionId,
    ctx.shellEnabled,
  );
  if (listRes.ok) {
    parts.push('### Directory listing\n```json\n' + JSON.stringify(listRes.result, null, 2) + '\n```');
  }

  const keywords = task.match(/[\u4e00-\u9fa5a-zA-Z0-9]{2,}/g)?.slice(0, 3) ?? [];
  if (keywords.length > 0) {
    const query = keywords.join(' ');
    const searchRes = await invokeAgentTool(
      'search_workspace',
      { query, limit: 10 },
      ctx.sessionId,
      ctx.shellEnabled,
    );
    if (searchRes.ok) {
      parts.push('### Search hits\n```json\n' + JSON.stringify(searchRes.result, null, 2) + '\n```');
    }

    const grepRes = await invokeAgentTool(
      'grep_content',
      { pattern: keywords[0]!, path: '.', maxResults: 20 },
      ctx.sessionId,
      ctx.shellEnabled,
    );
    if (grepRes.ok) {
      parts.push('### Grep hits\n```json\n' + JSON.stringify(grepRes.result, null, 2) + '\n```');
    }
  }

  const globPattern = task.match(/\.(md|txt|json|ts|rs|py)\b/i) ? '**/*.{md,txt,json,ts,rs,py}' : '**/*.md';
  const globRes = await invokeAgentTool(
    'glob_files',
    { pattern: globPattern, maxResults: 15 },
    ctx.sessionId,
    ctx.shellEnabled,
  );
  if (globRes.ok) {
    const matches = (globRes.result as { matches?: string[] }).matches ?? [];
    parts.push(`### Glob (${globPattern})\n${matches.slice(0, 10).join('\n')}`);
    for (const filePath of matches.slice(0, 3)) {
      const readRes = await invokeAgentTool(
        'read_file',
        { path: filePath },
        ctx.sessionId,
        ctx.shellEnabled,
      );
      if (readRes.ok) {
        const content = (readRes.result as { content?: string }).content ?? '';
        const preview = content.slice(0, 2000);
        parts.push(`### Preview: ${filePath}\n\`\`\`\n${preview}\n\`\`\``);
      }
    }
  }

  parts.push('\n### Summary\nSub-agent completed read-only exploration. Review the listings above.');
  log.info('Subagent delegation completed', { taskLen: task.length, sections: parts.length });
  return parts.join('\n\n');
}

export { READ_TOOLS };
