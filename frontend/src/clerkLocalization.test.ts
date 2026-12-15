import { enUS } from '@clerk/localizations';
import { ltLT } from './clerkLocalization';

type Tree = { [key: string]: string | Tree | undefined };

function leaves(tree: Tree, prefix = ''): Array<[string, string]> {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') return [[path, value] as [string, string]];
    return value ? leaves(value, path) : [];
  });
}

function at(tree: Tree, path: string): unknown {
  return path.split('.').reduce<unknown>((node, key) => (node as Tree | undefined)?.[key], tree);
}

// The {{ ... }} parts Clerk fills in, with the date locale and the text of a link left out
// (link("Terms of Service") is the words the link is put on, translated like the rest)
function placeholders(text: string): string[] {
  return [...text.matchAll(/{{(.*?)}}/g)]
    .map((m) =>
      m[1]
        .replace(/'(en-US|lt-LT)'/g, "'locale'")
        .replace(/link\("[^"]*"\)/g, 'link("text")')
        .replace(/\s+/g, '')
    )
    .sort();
}

const translated = leaves(ltLT as Tree).filter(([path]) => path !== 'locale');

describe('ltLT', () => {
  it('only has keys that Clerk has, so none is silently ignored', () => {
    const unknown = translated.filter(([path]) => typeof at(enUS as Tree, path) !== 'string');
    expect(unknown.map(([path]) => path)).toEqual([]);
  });

  it('keeps the placeholders of the English text', () => {
    for (const [path, text] of translated) {
      expect([path, placeholders(text)]).toEqual([
        path,
        placeholders(at(enUS as Tree, path) as string),
      ]);
    }
  });

  it('formats dates in Lithuanian', () => {
    const texts = translated.map(([, text]) => text).join('\n');
    expect(texts).not.toContain('en-US');
    expect(ltLT.dates?.sameDay).toContain("timeString('lt-LT')");
  });

  it('asks to type exactly the text that deleting the account checks for', () => {
    // Clerk enables the button when the input equals this placeholder
    const phrase = ltLT.formFieldInputPlaceholder__confirmDeletionUserAccount;
    expect(phrase).toBe('Ištrinti paskyrą');
    expect(ltLT.userProfile?.deletePage?.actionDescription).toContain(`„${phrase}“`);
  });
});
