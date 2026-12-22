import type { LogEntry } from '../types';

/** Keep user text on one line, so a name with a newline cannot break a heading. */
function oneLine(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, ' ').trim();
}

/** How long a download link stays valid; revoking at once can cancel the save. */
const DOWNLOAD_URL_LIFETIME_MS = 10_000;

/** Export the session combat log as markdown for a recap. */
export function sessionLogToMarkdown(
  log: LogEntry[],
  opts?: { campaignName?: string; sessionNumber?: number; title?: string },
): string {
  const title = opts?.title ?? 'Session log';
  const header = [
    `# ${oneLine(title)}`,
    '',
    opts?.campaignName ? `Campaign: ${oneLine(opts.campaignName)}` : null,
    opts?.sessionNumber != null ? `Session: ${opts.sessionNumber}` : null,
    `Exported: ${new Date().toISOString()}`,
    '',
    '---',
    '',
    '',
  ]
    // Drop only the absent lines. The '' entries are the blank lines markdown
    // needs: without them '---' becomes a heading underline and glues onto
    // the first entry.
    .filter((line): line is string => line != null)
    .join('\n');

  if (log.length === 0) {
    return `${header}_No events logged._\n`;
  }

  const lines = log.map((e) => {
    const t = new Date(e.at).toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const kind = e.kind ? ` _(${e.kind})_` : '';
    return `- **${t}**${kind} — ${e.message}`;
  });

  return `${header}${lines.join('\n')}\n`;
}

export function downloadText(filename: string, contents: string, mime = 'text/plain') {
  const blob = new Blob([contents], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
}
