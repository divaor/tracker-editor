import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandText, nextFilledLine, sendAt, withoutPrompt } from '../app/js/terminalSend.js';

test('prompts written before commands are left out', () => {
  assert.equal(withoutPrompt('$ npm test'), 'npm test');
  assert.equal(withoutPrompt('  $ ls -la'), '  ls -la');
  assert.equal(withoutPrompt('echo $HOME'), 'echo $HOME');
  assert.equal(withoutPrompt('$HOME/bin/x'), '$HOME/bin/x');
});

test('commandText trims ends, blank edges and the shared indentation', () => {
  assert.equal(commandText('\n    $ cd app  \n    npm ci\n\n'), 'cd app\nnpm ci');
  assert.equal(commandText('  a\n    b'), 'a\n  b');
  assert.equal(commandText('a\r\nb'), 'a\nb');
  assert.equal(commandText('   '), '');
});

test('a line is sent and the cursor goes to the next line with something on it', () => {
  const text = 'cd /srv\n\n$ git pull\nexit';
  const first = sendAt(text, 2);
  assert.deepEqual([first.text, first.from, first.to, first.next], ['cd /srv', 0, 7, 9]);
  const second = sendAt(text, first.next);
  assert.equal(second.text, 'git pull');
  assert.equal(text.slice(second.next), 'exit');
  assert.equal(sendAt(text, text.length).next, null);
  assert.equal(sendAt(text, 8).text, '');
  assert.equal(nextFilledLine('a\n \n\nb', 0), 5);
});

test('Markdown: a fence line sends the block, a line inside only itself, a code span its command', () => {
  const md = 'Steps:\n\n```bash\n$ python3 -m venv ~/hf\n. ~/hf/bin/activate\n```\nThen `pip install huggingface_hub` and go.\nTwo: `a` and `b`.';
  const open = md.indexOf('```bash');
  const block = sendAt(md, open + 2, { markdown: true });
  assert.equal(block.text, 'python3 -m venv ~/hf\n. ~/hf/bin/activate');
  assert.equal(block.block, true);
  assert.equal(md.slice(block.next).split('\n')[0], 'Then `pip install huggingface_hub` and go.');
  const close = md.indexOf('```\nThen');
  assert.equal(sendAt(md, close + 1, { markdown: true }).text, block.text);
  assert.equal(sendAt(md, md.indexOf('. ~/hf'), { markdown: true }).text, '. ~/hf/bin/activate');
  assert.equal(sendAt(md, md.indexOf('Then'), { markdown: true }).text, 'pip install huggingface_hub');
  // Two spans: the whole line (the person picks by selecting).
  assert.equal(sendAt(md, md.indexOf('Two'), { markdown: true }).text, 'Two: `a` and `b`.');
  // Not Markdown: backticks are the shell's.
  assert.equal(sendAt('echo `date`', 0).text, 'echo `date`');
});
