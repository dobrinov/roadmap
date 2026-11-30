/**
 * Which tools from the person's connected apps Claude may use for Roadmap: only ones that read.
 *
 * A server's own "read-only" labels aren't trusted (each server sets them itself, and some mark tools that make
 * things as read-only), so this is an explicit list per app. Anything not listed, including every tool that
 * posts, edits, creates or fetches a web address, is refused. An app that isn't listed stays closed until
 * its read tools are added here.
 */
const APPS: Array<{ label: string; server: RegExp; tools: string[] }> = [
  {
    label: 'Jira and Confluence',
    server: /atlassian/i,
    tools: [
      'getAccessibleAtlassianResources', 'atlassianUserInfo',
      'searchJiraIssuesUsingJql', 'getJiraIssue', 'listJiraIssueComments',
      'searchConfluence', 'getConfluenceContent', 'search',
      // `executeRead` runs only operations the server itself classes as reads; writes need executeWrite/executeDestructive.
      'discover', 'executeRead',
    ],
  },
  {
    label: 'Slack',
    server: /slack/i,
    tools: [
      'slack_search_public', 'slack_search_public_and_private', 'slack_search_channels', 'slack_search_users',
      'slack_read_channel', 'slack_read_thread', 'slack_read_canvas', 'slack_read_user_profile', 'slack_list_channel_members',
    ],
  },
  {
    label: 'meetings',
    server: /meetings/i,
    tools: ['list_meetings', 'get_meeting', 'get_meeting_transcript', 'get_meeting_action_items'],
  },
];

/** The apps Claude can read, for the settings text. */
export const READABLE_APPS = APPS.map((a) => a.label);

/**
 * Whether a tool call from a connected app may run. `server` is where Claude Code says the tool came from;
 * only connectors from the person's Claude account count, not servers a plugin or local config adds.
 */
export function readableTool(toolName: string, server: { name: string; source: string } | undefined): string | null {
  if (!server || server.source !== 'claudeai') return null;
  const tool = toolName.slice(toolName.lastIndexOf('__') + 2);
  const app = APPS.find((a) => a.server.test(server.name) && a.tools.includes(tool));
  return app ? app.label : null;
}
