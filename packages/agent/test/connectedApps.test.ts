import { describe, expect, it } from 'vitest';
import type { HookInput } from '@anthropic-ai/claude-agent-sdk';
import { readableTool, toolGate } from '../src';

const claudeai = (name: string) => ({ name, source: 'claudeai' });
const call = (tool_name: string, mcp_server?: { name: string; source: string }) =>
  ({ hook_event_name: 'PreToolUse', tool_name, tool_input: {}, tool_use_id: 't', mcp_server, session_id: 's', transcript_path: '', cwd: '' }) as unknown as HookInput;
const decision = async (readApps: boolean, input: HookInput) => {
  const out = await toolGate(readApps, () => {})(input, 't', { signal: new AbortController().signal }) as { hookSpecificOutput: { permissionDecision: string } };
  return out.hookSpecificOutput.permissionDecision;
};

describe('readableTool', () => {
  it('allows listed read tools of connectors on the Claude account', () => {
    expect(readableTool('mcp__claude_ai_Atlassian_MCP__searchJiraIssuesUsingJql', claudeai('claude.ai Atlassian MCP'))).toBe('Jira and Confluence');
    expect(readableTool('mcp__claude_ai_Slack__slack_read_thread', claudeai('claude.ai Slack'))).toBe('Slack');
    expect(readableTool('mcp__claude_ai_Meetings__get_meeting', claudeai('claude.ai Meetings'))).toBe('meetings');
  });
  it('refuses anything that writes', () => {
    for (const [tool, server] of [
      ['slack_send_message', 'claude.ai Slack'], ['slack_schedule_message', 'claude.ai Slack'], ['slack_update_canvas', 'claude.ai Slack'],
      ['editJiraIssue', 'claude.ai Atlassian MCP'], ['createJiraIssue', 'claude.ai Atlassian MCP'], ['executeWrite', 'claude.ai Atlassian MCP'],
      ['executeDestructive', 'claude.ai Atlassian MCP'], ['transitionJiraIssue', 'claude.ai Atlassian MCP'],
    ]) expect(readableTool(`mcp__x__${tool}`, claudeai(server!))).toBeNull();
  });
  it('refuses apps that are not listed, and servers not from the Claude account', () => {
    expect(readableTool('mcp__figma__get_screenshot', { name: 'figma', source: 'user' })).toBeNull();
    expect(readableTool('mcp__slack__slack_read_thread', { name: 'slack', source: 'user' })).toBeNull();
    expect(readableTool('mcp__x__getJiraIssue', undefined)).toBeNull();
  });
});

describe('toolGate', () => {
  it('always allows the plan tools, and nothing else when reading apps is off', async () => {
    expect(await decision(false, call('mcp__plan__shift_item', { name: 'plan', source: 'sdk' }))).toBe('allow');
    expect(await decision(false, call('mcp__claude_ai_Slack__slack_read_thread', claudeai('claude.ai Slack')))).toBe('deny');
    expect(await decision(false, call('Bash'))).toBe('deny');
  });
  it('allows read tools when on, still refusing writes and look-alike plan servers', async () => {
    expect(await decision(true, call('mcp__claude_ai_Slack__slack_read_thread', claudeai('claude.ai Slack')))).toBe('allow');
    expect(await decision(true, call('mcp__claude_ai_Slack__slack_send_message', claudeai('claude.ai Slack')))).toBe('deny');
    expect(await decision(true, call('mcp__plan__shift_item', { name: 'plan', source: 'user' }))).toBe('deny');
  });
});
