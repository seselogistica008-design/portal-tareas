const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const sandbox = {window:{}};
vm.runInNewContext(fs.readFileSync('assets/emoji-data.js','utf8'),sandbox);
const {EmojiShortcuts: s,EMOJI_GROUPS: groups} = sandbox.window;
const all = groups.flatMap(g=>g.items);
const resolve = (text,typed=':',caret=text.length)=>s.replacement(text,caret,typed);
test('every catalog emoji has a unique working primary shortcut',()=>{
  assert.equal(all.length,399);
  const codes=new Set();
  for(const [emoji] of all){
    const code=s.primary(emoji);
    assert.ok(code);assert.ok(!codes.has(code),code);codes.add(code);
    assert.equal(resolve(':'+code+':').emoji,emoji);
  }
});
test('common Spanish and English aliases and case handling',()=>{
  for(const [code,emoji] of [['sob','😭'],['LLANTO','😭'],['heart','❤️'],['corazón','❤️'],['joy','😂'],['+1','👍'],['dog','🐶'],['tada','🎉']]){
    assert.equal(resolve('Hola :'+code+':').emoji,emoji);
  }
});
test('unknown, escaped, URL and identifier tokens are not replaced',()=>{
  for(const value of [':does_not_exist:','https://host/:heart:','x:heart:','\\:heart:','abc_:sob:','12:30:']){
    assert.equal(resolve(value),null,value);
  }
});
test('caret offsets preserve surrounding text and classic emoticons wait for space',()=>{
  const text='hola :heart: mundo';
  const r=resolve(text,':',12);
  assert.equal(text.slice(0,r.start)+r.value+text.slice(r.end),'hola ❤️ mundo');
  assert.equal(resolve(':D','D'),null);
  assert.equal(resolve(':D ',' ').value,'😄 ');
  assert.equal(resolve('<3 ',' ').value,'❤️ ');
  assert.equal(resolve('https://x/:) ',' '),null);
});
test('recents deduplicate, filter unknowns and cap at 24',()=>{
  const list=Array.from(s.recent(['❤️','😭','❤️','bad'],'😭'));
  assert.deepEqual(list,['😭','❤️']);
  assert.equal(s.recent(all.map(x=>x[0]),'❤️').length,24);
  assert.equal(s.recent(all.map(x=>x[0]),'❤️')[0],'❤️');
  assert.deepEqual(Array.from(s.recent(null)),[]);
});
