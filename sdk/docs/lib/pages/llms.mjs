/**
 * `llms.txt` from the page list, and `llms-full.md` as every page, narrative
 * and generated, in page-list order.
 */
import { sitePath } from '../site.mjs';

export { sitePath };

/**
 * The page list with every page's title and description filled in. Its links are the pages as Markdown on the `docs-site`
 * branch, which every push to main writes again, so an agent never reads a copy older than main.
 */
export function llmsTxt(pages, rendered) {
  const lines = [`# ${pages.name}`, '', `> ${pages.summary}`, ''];
  for (const group of pages.groups) {
    lines.push(`## ${group.title}`, '');
    for (const page of group.pages) {
      lines.push(`- [${page.title}](${pages.markdown}/${page.path}.md): ${page.description}`);
    }
    lines.push('');
  }
  lines.push('## Optional', '');
  lines.push(`- [Every page in one file](${pages.markdown}/llms-full.md): the pages above, concatenated in this order.`);
  lines.push('');
  if (rendered.size !== pages.groups.flatMap((g) => g.pages).length) throw new Error('page list and rendered pages differ');
  return `${lines.join('\n')}\n`.replace(/\n{3,}/g, '\n\n');
}

export function llmsFull(pages, rendered) {
  const out = [`# ${pages.name}: every page`, '', `> ${pages.summary}`, ''];
  for (const group of pages.groups) {
    for (const page of group.pages) {
      const body = rendered.get(page.path);
      if (!body) throw new Error(`no rendered page for ${page.path}`);
      out.push(`<!-- ${page.path} -->`, '', body.replace(/\n+$/, ''), '');
    }
  }
  return `${out.join('\n')}\n`;
}
