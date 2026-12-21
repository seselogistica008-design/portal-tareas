/* Markdown seguro para lectura y escritura en el portal. */
(function(root){
'use strict';
function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c];});}
function url(v){v=String(v||'').trim();return /^(https?:\/\/|mailto:)/i.test(v)?v:'';}
function inline(v){
var t=esc(v);
t=t.replace(/`([^`\n]+)`/g,'<code>$1</code>');
t=t.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g,function(_,label,href){var u=url(href);return u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+label+'</a>':label;});
t=t.replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/__([^_\n]+)__/g,'<strong>$1</strong>');
t=t.replace(/~~([^~\n]+)~~/g,'<del>$1</del>').replace(/\+\+([^+\n]+)\+\+/g,'<u>$1</u>');
t=t.replace(/(^|[^*])\*([^*\n]+)\*/g,'$1<em>$2</em>').replace(/(^|[^_])_([^_\n]+)_/g,'$1<em>$2</em>');
return t;
}
function render(md){
var lines=String(md==null?'':md).replace(/\r\n?/g,'\n').split('\n'),out=[],p=[],list='';
function flush(){if(p.length){out.push('<p>'+inline(p.join('\n')).replace(/\n/g,'<br>')+'</p>');p=[];}}
function close(){if(list){out.push('</'+list+'>');list='';}}
lines.forEach(function(line){
var h=/^(#{1,4})\s+(.+)$/.exec(line),b=/^\s*[-*+]\s+(.+)$/.exec(line),o=/^\s*\d+[.)]\s+(.+)$/.exec(line);
if(!line.trim()){flush();close();return;}
if(/^\s*([-*_])\1\1+\s*$/.test(line)){flush();close();out.push('<hr>');return;}
if(h){flush();close();var n=h[1].length;out.push('<h'+n+'>'+inline(h[2])+'</h'+n+'>');return;}
if(/^>\s?/.test(line)){flush();close();out.push('<blockquote>'+inline(line.replace(/^>\s?/,''))+'</blockquote>');return;}
if(b||o){flush();var type=b?'ul':'ol';if(list!==type){close();out.push('<'+type+'>');list=type;}out.push('<li>'+inline((b||o)[1])+'</li>');return;}
close();p.push(line);
});
flush();close();return out.join('');
}
// Parse a constrained Markdown subset; escape each literal exactly once.
// Do not perform replacements over generated HTML or link attributes.
var cvDelimiters=[['***','strong><em'],['___','strong><em'],['**','strong'],['__','strong'],['++','u'],['~~','del'],['*','em'],['_','em']];
function cvEscapedAt(text,index){
var count=0;while(index>0&&text.charAt(--index)==='\\')count++;return count%2===1;
}
function cvFindClose(text,marker,start){
var i=text.indexOf(marker,start);
while(i>=0){
if(!cvEscapedAt(text,i)){
if(marker.length!==1||(text[i-1]!==marker&&text[i+1]!==marker))return i;
}
i=text.indexOf(marker,i+marker.length);
}
return -1;
}
function cvInline(value,depth,allowWhitespace){
var text=String(value==null?'':value),out='',i=0;
depth=depth||0;
if(depth>12)return esc(text);
while(i<text.length){
var ch=text[i];
if(ch==='\\'&&i+1<text.length&&/[\\*_\x60~+\[\]#>.)-]/.test(text[i+1])){out+=esc(text[i+1]);i+=2;continue;}
if(ch==='\x60'){
var codeEnd=cvFindClose(text,'\x60',i+1);
if(codeEnd>i+1&&text.slice(i+1,codeEnd).indexOf('\n')===-1){out+='<code>'+esc(text.slice(i+1,codeEnd).replace(/\\([\\\x60])/g,'$1'))+'</code>';i=codeEnd+1;continue;}
}
if(ch==='['){
var labelEnd=cvFindClose(text,'](',i+1);
if(labelEnd>i+1){
var linkEnd=text.indexOf(')',labelEnd+2);
if(linkEnd>labelEnd+2){
var href=url(text.slice(labelEnd+2,linkEnd));
if(href&&!/\s/.test(href)&&text.slice(i+1,linkEnd).indexOf('\n')===-1){
out+='<a href="'+esc(href)+'" target="_blank" rel="noopener noreferrer">'+cvInline(text.slice(i+1,labelEnd),depth+1,allowWhitespace)+'</a>';i=linkEnd+1;continue;
}
}
}
}
var found=false;
for(var d=0;d<cvDelimiters.length;d++){
var marker=cvDelimiters[d][0],tag=cvDelimiters[d][1];
if(text.slice(i,i+marker.length)!==marker)continue;
if(marker==='_'&&i>0&&/[\p{L}\p{N}]/u.test(text[i-1]))continue;
var j=cvFindClose(text,marker,i+marker.length);
if(j<=i+marker.length||text.slice(i+marker.length,j).indexOf('\n')!==-1)continue;
var inner=text.slice(i+marker.length,j);
if(!allowWhitespace&&!inner.trim())continue;
var content=cvInline(inner,depth+1,allowWhitespace);
out+=tag==='strong><em'?'<strong><em>'+content+'</em></strong>':'<'+tag+'>'+content+'</'+tag+'>';i=j+marker.length;found=true;break;
}
if(!found){out+=esc(ch);i++;}
}
return out;
}
function renderCvBlocks(md){
var lines=String(md==null?'':md).replace(/\r\n?/g,'\n').split('\n'),out=[],p=[],list='';
function flush(){if(p.length){out.push('<p>'+cvInline(p.join('\n')).replace(/\n/g,'<br>')+'</p>');p=[];}}
function close(){if(list){out.push('</'+list+'>');list='';}}
lines.forEach(function(line){
var h=/^(#{1,6})\s+(.+)$/.exec(line)||/^(#{1,6})(?!#)([^#].*?)\1\s*$/.exec(line),b=/^\s*[-*+]\s+(.+)$/.exec(line),o=/^\s*\d+[.)]\s+(.+)$/.exec(line);
if(!line.trim()){flush();close();return;}
if(/^\s*([-*_])\1\1+\s*$/.test(line)){flush();close();out.push('<hr>');return;}
if(h){flush();close();var n=h[1].length;out.push('<h'+n+'>'+cvInline(h[2].replace(/\s+#+\s*$/,''))+'</h'+n+'>');return;}
if(/^>\s?/.test(line)){flush();close();out.push('<blockquote>'+cvInline(line.replace(/^>\s?/,''))+'</blockquote>');return;}
if(b||o){flush();var type=b?'ul':'ol';if(list!==type){close();out.push('<'+type+'>');list=type;}out.push('<li>'+cvInline((b||o)[1])+'</li>');return;}
close();p.push(line);
});
flush();close();return out.join('');
}
// CV summaries share the same visual labels regardless of the provider's
// Markdown spelling. Keep the stored text untouched; never interpret raw HTML.
function renderCvSummary(md){
var source=String(md==null?'':md).replace(/\r\n?/g,'\n');
var labels=[
{key:'title',label:'Resumen ejecutivo del perfil profesional'},
{key:'pending',label:'Aspectos pendientes de validación'},
{key:'conclusion',label:'Conclusión'}
];
var lines=source.split('\n'),normalized=[];
lines.forEach(function(line){
var clean=line.trim();
if(/^#{1,6}/.test(clean))clean=clean.replace(/^#{1,6}\s*/,'').replace(/#+\s*$/,'').trim();
for(var i=0;i<labels.length;i++){
var label=labels[i].label;
var prefix='(?:\\*\\*'+label+'\\s*:\\*\\*|__'+label+'\\s*:__|\\*\\*'+label+'\\*\\*\\s*:|__'+label+'__\\s*:|'+label+'\\s*:)';
var match=new RegExp('^'+prefix+'\\s*(.*)$','i').exec(clean);
var standalone=new RegExp('^(?:\\*\\*|__)?'+label+'(?:\\*\\*|__)?\\s*$','i').test(clean);
if(match||standalone){
normalized.push('',(labels[i].key==='title'?'## ':'### ')+label,'');
if(match&&match[1])normalized.push(match[1]);
return;
}
}
normalized.push(line);
});
return renderCvBlocks(normalized.join('\n'));
}
function toolbarHTML(){
var items=[['bold','<strong>B</strong>','Negrita'],['italic','<em>I</em>','Cursiva'],['underline','<u>U</u>','Subrayado'],['strike','<s>S</s>','Tachado'],['sep','',''],['heading','H','Subtítulo'],['bullet','•','Viñetas'],['ordered','1.','Lista numerada'],['quote','❝','Cita'],['link','↗','Enlace']];
return '<div class="rich-toolbar" role="toolbar" aria-label="Formato de texto">'+items.map(function(x){return x[0]==='sep'?'<span class="rich-toolbar-separator" aria-hidden="true"></span>':'<button type="button" data-rich-command="'+x[0]+'" aria-label="'+x[2]+'" title="'+x[2]+'"'+(x[0]==='link'?'':' aria-pressed="false"')+'>'+x[1]+'</button>';}).join('')+'</div>';
}
function apply(el,cmd){
var s=el.selectionStart||0,e=el.selectionEnd||s,v=el.value,selected=v.slice(s,e),before=v.slice(0,s),after=v.slice(e),pair=null,insert=selected||'texto',cs=s,ce=s;
if(['heading','bullet','ordered','quote'].indexOf(cmd)>=0){
var ls=before.lastIndexOf('\n')+1,le=v.indexOf('\n',e);if(le<0)le=v.length;
var prefix=cmd==='heading'?'### ':cmd==='bullet'?'- ':cmd==='ordered'?'1. ':'> ';
var block=v.slice(ls,le).split('\n').map(function(line){return prefix+line.replace(/^(#{1,4}\s+|[-*+]\s+|\d+[.)]\s+|>\s?)/,'');}).join('\n');
el.value=v.slice(0,ls)+block+v.slice(le);cs=ls;ce=ls+block.length;
}else{
pair=cmd==='bold'?['**','**']:cmd==='italic'?['*','*']:cmd==='underline'?['++','++']:cmd==='strike'?['~~','~~']:cmd==='link'?['[','](https://)']:null;
if(!pair)return;insert=selected||(cmd==='link'?'texto del enlace':'texto');
el.value=before+pair[0]+insert+pair[1]+after;cs=s+pair[0].length;ce=cs+insert.length;
}
el.focus();el.setSelectionRange(cs,ce);el.dispatchEvent(new Event('input',{bubbles:true}));
}
// Visual editing uses the original textarea as the form/storage contract.
// Only a controlled Markdown subset is serialized; pasted HTML never enters
// the editor. The existing textarea editor remains a compatibility fallback.
var sources=new WeakMap(),surfaces=new WeakMap();
var nativeFormats={bold:'bold',italic:'italic',underline:'underline',strike:'strikeThrough',bullet:'insertUnorderedList',ordered:'insertOrderedList'};
var activeToolbarState=null;
// The editor serializes logical lines with explicit formatting and list depth.
// An edit is committed only if the saved Markdown reconstructs the same model.
const MAX_LIST_DEPTH=12;
function literalMarkdown(value){
return String(value).replace(/[\\\x60*_~+\[\]#>]/g,function(c){return '\\'+c;})
.replace(/(^|\n)([ \t]*)(-|\d+[.)])(?=\s|$)/g,function(_,a,b,c){return a+b+(c==='-'?'\\-':c.slice(0,-1)+'\\'+c.slice(-1));})
.replace(/(^|\n)([ \t]*)(-{3,})(?=\s|$)/g,function(_,a,b,c){return a+b+'\\'+c;});
}
function rejectFormat(){throw new Error('unsupported_rich_format');}
function safeHref(value){
var href=url(value);
return href&&!/\s/.test(href)?href.replace(/[()]/g,function(c){return c==='('?'%28':'%29';}):'';
}
function marksForElement(node,inherited){
var tag=node.tagName,style=node.style||{},m=Object.assign({},inherited);
if(!/^(B|STRONG|I|EM|U|S|STRIKE|DEL|SPAN|A|CODE)$/.test(tag))rejectFormat();
if(tag==='B'||tag==='STRONG'||style.fontWeight==='bold'||Number(style.fontWeight)>=600)m.b=true;
if(style.fontWeight==='normal'||style.fontWeight==='400')delete m.b;
if(tag==='I'||tag==='EM'||style.fontStyle==='italic')m.i=true;
if(style.fontStyle==='normal')delete m.i;
var decoration=String(style.textDecorationLine||style.textDecoration||'');
if(tag==='U'||/\bunderline\b/.test(decoration))m.u=true;
if(tag==='S'||tag==='STRIKE'||tag==='DEL'||/\bline-through\b/.test(decoration))m.s=true;
if(decoration==='none'){delete m.u;delete m.s;}
if(tag==='CODE')m.c=true;
if(tag==='A'){m.a=safeHref(node.getAttribute('href'));if(!m.a)rejectFormat();}
// Never silently drop additional browser formatting.
for(var i=0;i<(style.length||0);i++){
if(!/^(font-weight|font-style|text-decoration|text-decoration-line|text-decoration-color|text-decoration-style)$/.test(style[i]))rejectFormat();
}
return m;
}
function inlineLines(nodes,inherited){
var lines=[[]];
function add(text,marks){
var parts=String(text).replace(/\u00a0/g,' ').split('\n');
parts.forEach(function(part,index){
if(index)lines.push([]);
if(!part)return;
var list=lines[lines.length-1],key=['a','b','i','u','s','c'].filter(function(k){return marks[k];}).map(function(k){return [k,marks[k]];});
var last=list[list.length-1];
if(last&&JSON.stringify(last.marks)===JSON.stringify(key))last.text+=part;
else list.push({text:part,marks:key});
});
}
function visit(node,marks){
if(node.nodeType===3){add(node.nodeValue,marks);return;}
if(node.nodeType!==1)rejectFormat();
if(node.tagName==='BR'){lines.push([]);return;}
var next=marksForElement(node,marks);
Array.from(node.childNodes).forEach(function(child){visit(child,next);});
}
nodes.forEach(function(node){visit(node,inherited||{});});
// Chromium and other browsers leave a final BR as a caret placeholder.
var tail=nodes[nodes.length-1];
while(tail&&tail.lastChild)tail=tail.lastChild;
if(tail&&tail.nodeType===1&&tail.tagName==='BR'&&lines.length>1&&!lines[lines.length-1].length)lines.pop();
return lines;
}
function plainRuns(runs){return runs.map(function(run){return run.text;}).join('');}
function lineRecord(kind,runs,extra){return Object.assign({kind:kind,runs:runs},extra||{});}
function documentModel(editor){
var out=[];
// Block-level browser styles cannot be discarded without changing what is
// visible. Reject unsupported block styling rather than losing it silently.
function checkBlock(node){
if(node.style&&node.style.length)rejectFormat();
if(node.hasAttribute('align')||node.hasAttribute('reversed')||node.hasAttribute('type'))rejectFormat();
}
function linesFrom(nodes,kind,extra){
inlineLines(nodes).forEach(function(runs){out.push(lineRecord(kind,runs,extra));});
}
function listFrom(node,depth){
if(depth>MAX_LIST_DEPTH)rejectFormat();
checkBlock(node);
var ordered=node.tagName==='OL',number=Number(node.getAttribute('start')||1);
if(ordered&&(!Number.isInteger(number)||number<0||number>999999999))rejectFormat();
Array.from(node.childNodes).forEach(function(item){
if(item.nodeType===3&&!item.nodeValue.trim())return;
if(item.nodeType!==1||item.tagName!=='LI')rejectFormat();
checkBlock(item);
if(ordered&&item.hasAttribute('value'))number=Number(item.getAttribute('value'));
if(ordered&&(!Number.isInteger(number)||number<0||number>999999999))rejectFormat();
var prefix={depth:depth,ordered:ordered,number:ordered?number:0};
var buffer=[],itemLines=[],emitted=false,seenChild=false;
function flush(){if(buffer.length){itemLines.push.apply(itemLines,inlineLines(buffer));buffer=[];}}
function emit(){
if(emitted)return;
flush();
if(!itemLines.length)itemLines.push([]);
itemLines.forEach(function(runs,index){out.push(lineRecord(index?'continuation':'item',runs,prefix));});
emitted=true;
}
Array.from(item.childNodes).forEach(function(child){
var tag=child.nodeType===1?child.tagName:'';
if(tag==='UL'||tag==='OL'){
emit();seenChild=true;listFrom(child,depth+1);return;
}
if(seenChild){
if(child.nodeType===3&&!child.nodeValue.trim())return;
// This shape cannot be represented without changing the parent/child order.
rejectFormat();
}
if(tag==='P'||tag==='DIV'){checkBlock(child);flush();itemLines.push.apply(itemLines,inlineLines(Array.from(child.childNodes)));return;}
buffer.push(child);
});
emit();
if(ordered)number++;
});
}
function scan(container){
var buffer=[];
function flush(){if(buffer.length){linesFrom(buffer,'text');buffer=[];}}
Array.from(container.childNodes).forEach(function(node){
var tag=node.nodeType===1?node.tagName:'';
if(/^(P|DIV|H[1-6]|BLOCKQUOTE|UL|OL|HR)$/.test(tag)){
checkBlock(node);
flush();
if(tag==='UL'||tag==='OL')listFrom(node,0);
else if(tag==='HR')out.push(lineRecord('rule',[]));
else if(/^H[1-6]$/.test(tag)){
var lines=inlineLines(Array.from(node.childNodes));
if(lines.length!==1)rejectFormat();
out.push(lineRecord('heading',lines[0],{level:Number(tag[1])}));
}else if(tag==='BLOCKQUOTE')linesFrom(Array.from(node.childNodes),'quote');
else if(node.querySelector('div,p,h1,h2,h3,h4,h5,h6,ul,ol,blockquote,hr'))scan(node);
else linesFrom(Array.from(node.childNodes),'text');
}else buffer.push(node);
});
flush();
}
scan(editor);
// The existing cloud/form handlers trim outer whitespace. Internal blank
// lines remain individual records rather than being discarded.
while(out.length&&out[0].kind==='text'&&!plainRuns(out[0].runs).trim())out.shift();
while(out.length&&out[out.length-1].kind==='text'&&!plainRuns(out[out.length-1].runs).trim())out.pop();
return out;
}
function encodeRuns(runs){
var active=[],out='';
var tokens={b:['__','__'],i:['*','*'],u:['++','++'],s:['~~','~~'],c:['\x60','\x60']};
function close(mark){return mark[0]==='a'?']('+mark[1]+')':tokens[mark[0]][1];}
function open(mark){return mark[0]==='a'?'[':tokens[mark[0]][0];}
runs.forEach(function(run){
var next=run.marks,common=0;
while(common<active.length&&common<next.length&&active[common][0]===next[common][0]&&active[common][1]===next[common][1])common++;
for(var i=active.length-1;i>=common;i--)out+=close(active[i]);
for(var j=common;j<next.length;j++)out+=open(next[j]);
out+=next.some(function(mark){return mark[0]==='c';})?run.text.replace(/[\\\x60]/g,function(ch){return '\\'+ch;}):literalMarkdown(run.text);
active=next;
});
for(var i=active.length-1;i>=0;i--)out+=close(active[i]);
return out;
}
function serializeModel(model){
return model.map(function(line){
var content=encodeRuns(line.runs),indent='  '.repeat(line.depth||0);
if(line.kind==='item')return indent+(line.ordered?line.number+'.':'-')+' '+content;
if(line.kind==='continuation')return indent+'  '+content;
if(line.kind==='heading')return '#'.repeat(line.level)+(content?' '+content:'');
if(line.kind==='quote')return '> '+content;
if(line.kind==='rule')return '---';
return content;
}).join('\n');
}
// General rich fields retain the same Markdown subset as before, with
// nested lists and explicit blank lines. CV presentation stays separate.
function richListMatch(line){
var match=/^([ \t]*)([-*+]|\d{1,9}[.)])(?:[ \t]+(.*)|$)/.exec(line);
if(!match)return null;
return {indent:match[1].replace(/\t/g,'  ').length,ordered:/^\d/.test(match[2]),number:parseInt(match[2],10)||0,text:match[3]||''};
}
function renderRich(md){
var lines=String(md==null?'':md).replace(/\r\n?/g,'\n').split('\n'),out=[];
if(!lines.some(function(line){return line.trim();}))return '';
function markup(text){return cvInline(text,0,true)||'<br>';}
function listAt(index,indent,ordered,depth){
if(depth>MAX_LIST_DEPTH)throw new Error('unsupported_rich_format');
var start=richListMatch(lines[index]),tag=ordered?'ol':'ul';
var html='<'+tag+(ordered?' start="'+start.number+'"':'')+'>';
var expected=start.number;
while(index<lines.length){
var item=richListMatch(lines[index]);
if(!item||item.indent!==indent||item.ordered!==ordered)break;
var empty=!item.text;
html+='<li'+(ordered&&item.number!==expected?' value="'+item.number+'"':'')+'>'+cvInline(item.text,0,true);
expected=item.number+1;index++;
while(index<lines.length){
var nested=richListMatch(lines[index]);
if(nested&&nested.indent>indent){
if(html.endsWith('<br>'))html+='<br>';
empty=false;
var child=listAt(index,nested.indent,nested.ordered,depth+1);
html+=child.html;index=child.index;continue;
}
if(!nested){
var spaces=/^[ \t]+/.exec(lines[index]);
if(spaces&&spaces[0].replace(/\t/g,'  ').length>=indent+2){
empty=false;
html+='<br>'+cvInline(lines[index].slice(Math.min(spaces[0].length,indent+2)),0,true);
index++;continue;
}
}
break;
}
// A trailing soft break needs its own caret placeholder on reconstruction.
if(empty||html.endsWith('<br>'))html+='<br>';
html+='</li>';
}
return {html:html+'</'+tag+'>',index:index};
}
for(var i=0;i<lines.length;){
var line=lines[i],item=richListMatch(line),heading=/^(#{1,6})(?:[ \t]+(.*)|$)/.exec(line);
if(/^\s*([-*_])\1\1+\s*$/.test(line)){out.push('<hr>');i++;continue;}
if(item){
try{var list=listAt(i,item.indent,item.ordered,0);out.push(list.html);i=list.index;continue;}
catch(error){/* Display oversized legacy nesting as escaped text. */}
}
if(heading){var level=heading[1].length;out.push('<h'+level+'>'+markup(heading[2]||'')+'</h'+level+'>');}
else if(/^>\s?/.test(line))out.push('<blockquote>'+markup(line.replace(/^>\s?/,''))+'</blockquote>');
else out.push('<div class="rich-line">'+markup(line)+'</div>');
i++;
}
return out.join('');
}
function canonicalRoundTrip(editor){
var model=documentModel(editor),value=serializeModel(model);
var reconstructed=document.createElement('div');
reconstructed.innerHTML=renderRich(value);
if(JSON.stringify(documentModel(reconstructed))!==JSON.stringify(model))rejectFormat();
return value;
}
function validSource(state,show){
var source=state.source,limit=source.maxLength,message='';
if(source.required&&!source.value.trim())message='Escribe texto antes de continuar.';
else if(limit>=0&&source.value.length>limit)message='El texto con formato supera el máximo de '+limit+' caracteres.';
source.setCustomValidity(message);
state.editor.setAttribute('aria-invalid',message&&show?'true':'false');
state.status.textContent=message&&show?message:'';
state.status.hidden=!(message&&show);
return !message;
}
function sync(state){
if(state.composing)return false;
if(state.editor.innerHTML===state.lastGoodHTML)return true;
try{
var value=canonicalRoundTrip(state.editor),limit=state.source.maxLength;
if(limit>=0&&value.length>limit)throw new Error('rich_limit');
state.lastGoodHTML=state.editor.innerHTML;
if(state.source.value!==value){
state.source.value=value;
state.source.dispatchEvent(new Event('input',{bubbles:true}));
}
validSource(state,false);
return true;
}catch(error){
// No partial, lossy serialization: restore the last accepted visual state
// and leave the original textarea and stored draft exactly as they were.
state.editor.innerHTML=state.lastGoodHTML;state.range=null;
focusState(state,true);
validSource(state,false);
state.status.textContent=error&&error.message==='rich_limit'
?'No se aplicó el cambio: supera el límite de caracteres.'
:'No se aplicó el último cambio porque su formato no puede conservarse al guardar.';
state.status.hidden=false;
return false;
}
}
function rangeInside(state,range){
return range&&state.editor.contains(range.startContainer)&&state.editor.contains(range.endContainer);
}
function toolbarButtons(state){
var wrap=state.source.closest('.rich-editor');
return wrap?Array.from(wrap.querySelectorAll('[data-rich-command]')).filter(function(button){return button.closest('.rich-editor')===wrap;}):[];
}
function setToolbarButton(button,value){
button.classList.toggle('is-active',value==='true');
button.classList.toggle('is-mixed',value==='mixed');
if(button.hasAttribute('aria-pressed'))button.setAttribute('aria-pressed',value);
}
function clearToolbar(state){
if(!state)return;
toolbarButtons(state).forEach(function(button){setToolbarButton(button,'false');});
if(activeToolbarState===state)activeToolbarState=null;
}
function selectedAncestor(range,selector,editor){
function ancestor(node){
var element=node.nodeType===1?node:node.parentElement;
var found=element&&element.closest(selector);
return found&&editor.contains(found)?found:null;
}
var start=ancestor(range.startContainer),end=ancestor(range.endContainer);
return start&&start===end;
}
function updateToolbar(state){
var selection=window.getSelection();
if(!state.editor.contains(document.activeElement)||!selection||!selection.rangeCount||!rangeInside(state,selection.getRangeAt(0)))return;
if(activeToolbarState&&activeToolbarState!==state)clearToolbar(activeToolbarState);
activeToolbarState=state;
var range=selection.getRangeAt(0),block='';
try{block=String(document.queryCommandValue('formatBlock')||'').replace(/[<>]/g,'').toLowerCase();}catch(error){}
toolbarButtons(state).forEach(function(button){
var command=button.dataset.richCommand,value='false';
try{
if(nativeFormats[command]){
var native=nativeFormats[command];
if(!range.collapsed&&typeof document.queryCommandIndeterm==='function'&&document.queryCommandIndeterm(native))value='mixed';
else if(document.queryCommandState(native))value='true';
}else if(command==='heading'&&( /^h[1-6]$/.test(block)||selectedAncestor(range,'h1,h2,h3,h4,h5,h6',state.editor)))value='true';
else if(command==='quote'&&(block==='blockquote'||selectedAncestor(range,'blockquote',state.editor)))value='true';
else if(command==='link'&&selectedAncestor(range,'a',state.editor))value='true';
}catch(error){/* Unsupported browser command: do not show a false active state. */}
setToolbarButton(button,value);
});
}
function saveSelection(state){
var selection=window.getSelection();
if(selection&&selection.rangeCount&&rangeInside(state,selection.getRangeAt(0)))state.range=selection.getRangeAt(0).cloneRange();
updateToolbar(state);
}
function focusState(state,end){
var alreadyFocused=state.editor.contains(document.activeElement);
state.editor.focus();
var selection=window.getSelection();
if(!selection)return;
// Avoid resetting the native typing style at an already focused caret.
if(!end&&alreadyFocused&&selection.rangeCount&&rangeInside(state,selection.getRangeAt(0))){saveSelection(state);return;}
var range=!end&&rangeInside(state,state.range)?state.range.cloneRange():document.createRange();
if(end||!rangeInside(state,range)){range.selectNodeContents(state.editor);range.collapse(false);}
selection.removeAllRanges();selection.addRange(range);state.range=range.cloneRange();
updateToolbar(state);
}
function insertVisualText(state,value){
focusState(state,false);
var ok=document.execCommand('insertText',false,String(value));
if(!ok){
var selection=window.getSelection();
if(selection&&selection.rangeCount&&rangeInside(state,selection.getRangeAt(0))){
var range=selection.getRangeAt(0);range.deleteContents();
var node=document.createTextNode(String(value));range.insertNode(node);range.setStartAfter(node);range.collapse(true);
selection.removeAllRanges();selection.addRange(range);
}
}
var accepted=sync(state);saveSelection(state);return accepted;
}
function applyVisual(state,command){
if(state.composing)return;
focusState(state,false);
var before=state.editor.innerHTML;
document.execCommand('styleWithCSS',false,false);
if(nativeFormats[command])document.execCommand(nativeFormats[command],false,null);
else if(command==='heading'||command==='quote'){
var tag=command==='heading'?'h3':'blockquote';
var current=String(document.queryCommandValue('formatBlock')||'').replace(/[<>]/g,'').toLowerCase();
document.execCommand('formatBlock',false,current===tag?'p':tag);
}else if(command==='link'){
saveSelection(state);
var raw=window.prompt('Dirección del enlace (https:// o mailto:)','https://');
if(raw===null)return;
var href=url(raw);
if(!href||/\s/.test(href)){state.status.textContent='Escribe una dirección https://, http:// o mailto: válida.';state.status.hidden=false;return;}
focusState(state,false);
var selection=window.getSelection();
if(selection&&selection.isCollapsed){
var safeLink='<a href="'+esc(href)+'" target="_blank" rel="noopener noreferrer">'+esc(href)+'</a>';
document.execCommand('insertHTML',false,safeLink);
}else document.execCommand('createLink',false,href);
}
if(state.editor.innerHTML!==before)sync(state);
saveSelection(state);
}
// Only replace a just-typed shortcut inside one text node. Never rewrite
// existing content, pasted text, links, formatting boundaries or IME input.
function replaceVisualEmoji(state,ev){
var shortcuts=root.EmojiShortcuts;
if(!shortcuts||!state.source.closest('.emoji-field')||ev.inputType!=='insertText'||(ev.data!==':'&&ev.data!==' '))return '';
var selection=window.getSelection();
if(!selection||!selection.isCollapsed||!selection.rangeCount)return '';
var range=selection.getRangeAt(0),node=range.startContainer;
if(!rangeInside(state,range)||node.nodeType!==3||!node.parentElement||node.parentElement.closest('a,code,pre'))return '';
// A token split across formatted nodes is intentionally left as text.
var match=shortcuts.replacement(node.data,range.startOffset,ev.data);
if(!match)return '';
// When the text node begins inside an inline element, a preceding adjacent
// text run could form a URL or identifier. Require a local boundary instead.
if(match.start===0){
  var preceding=document.createRange();preceding.selectNodeContents(state.editor);preceding.setEnd(node,0);
  var prev=preceding.toString();
  if(prev&&!/[\s([{¡¿]$/.test(prev))return '';
}
range.setStart(node,match.start);range.setEnd(node,match.end);
selection.removeAllRanges();selection.addRange(range);
state.replacingEmoji=true;
try{
  if(!document.execCommand('insertText',false,match.value)){
    range.deleteContents();var inserted=document.createTextNode(match.value);range.insertNode(inserted);
    range.setStartAfter(inserted);range.collapse(true);selection.removeAllRanges();selection.addRange(range);
  }
}finally{state.replacingEmoji=false;}
return match.emoji;
}
// Leave list Enter to the native editor (split item, or exit an empty item).
function inList(source){
var state=sources.get(source),sel=window.getSelection();
if(!state||!sel||!sel.rangeCount)return false;
var range=sel.getRangeAt(0);
return rangeInside(state,range)&&selectedAncestor(range,'li',state.editor);
}
function listMarker(text){
return /^(?:[-*+•]|1[.)])$/.test(text)?(/^1/.test(text)?'ol':'ul'):'';
}
function startList(state,ev){
if(!ev.cancelable||ev.isComposing||state.composing||ev.inputType!=='insertText'||ev.data!==' ')return;
var sel=window.getSelection();
if(!sel||!sel.isCollapsed||!sel.rangeCount)return;
var range=sel.getRangeAt(0),node=range.startContainer;
if(!rangeInside(state,range)||node.nodeType!==3||node.parentElement.closest('li,a,code,pre,blockquote,h1,h2,h3,h4,h5,h6'))return;
var tag=listMarker(node.data.slice(0,range.startOffset));
if(!tag)return;
var block=node.parentElement.closest('div,p');
if(!block||!state.editor.contains(block))return;
// Convert only a standalone marker at the start of this logical line.
if(range.startOffset!==node.length)return;
var top=node;
while(top.parentNode!==block){
  if(top.previousSibling||top.nextSibling)return;
  top=top.parentNode;
}
var prev=top.previousSibling,next=top.nextSibling;
if(prev&&prev.nodeName!=='BR'&&!(block===state.editor&&/^(DIV|P|OL|UL|HR|BLOCKQUOTE|H[1-6])$/.test(prev.nodeName)))return;
if(next&&(next.nodeName!=='BR'||next.nextSibling))return;
ev.preventDefault();
var list=document.createElement(tag),item=document.createElement('li');
item.appendChild(document.createElement('br'));list.appendChild(item);
if(block===state.editor){
  if(next)next.remove();
  top.replaceWith(list);
}else if(prev){
  if(next)next.remove();
  top.remove();
  block.after(list);
}else block.replaceWith(list);
range.setStart(item,0);range.collapse(true);sel.removeAllRanges();sel.addRange(range);
sync(state);saveSelection(state);
}
function enhanceSource(source){
if(sources.has(source))return sources.get(source);
if(!source.closest('.rich-editor')||source.readOnly||source.disabled||typeof document.execCommand!=='function')return null;
var editor=document.createElement('div'),status=document.createElement('p');
editor.className='rich-visual-editor rich-content';
editor.contentEditable='true';editor.setAttribute('role','textbox');editor.setAttribute('aria-multiline','true');
editor.setAttribute('aria-required',source.required?'true':'false');
var labels=Array.from(source.labels||[]),label=source.getAttribute('aria-label')||labels.map(function(item){return item.textContent.trim();}).join(' ')||source.placeholder||'Texto con formato';
editor.setAttribute('aria-label',label);
editor.setAttribute('data-placeholder',source.placeholder||'Escribe aquí…');
editor.style.minHeight=Math.max(58,Math.min(12,source.rows||2)*22+22)+'px';
editor.innerHTML=renderRich(source.value);
status.className='rich-editor-status';status.setAttribute('role','status');status.hidden=true;
source.before(editor);source.after(status);
source.classList.add('rich-source');source.tabIndex=-1;source.setAttribute('aria-hidden','true');
var state={source:source,editor:editor,status:status,range:null,lastGoodHTML:editor.innerHTML,composing:false};
sources.set(source,state);surfaces.set(editor,state);
labels.forEach(function(item){item.addEventListener('click',function(ev){if(ev.target===item){ev.preventDefault();focusState(state,false);}});});
editor.addEventListener('beforeinput',function(ev){startList(state,ev);});
editor.addEventListener('compositionstart',function(){state.composing=true;});
editor.addEventListener('compositionend',function(){state.composing=false;sync(state);saveSelection(state);});
editor.addEventListener('input',function(ev){
  if(state.composing||ev.isComposing||state.replacingEmoji)return;
  var emoji=replaceVisualEmoji(state,ev);
  var accepted=sync(state);saveSelection(state);
  if(accepted&&emoji)source.dispatchEvent(new CustomEvent('portal-emoji-used',{bubbles:true,detail:{emoji:emoji}}));
});
editor.addEventListener('paste',function(ev){ev.preventDefault();if(ev.clipboardData)insertVisualText(state,ev.clipboardData.getData('text/plain'));});
editor.addEventListener('drop',function(ev){ev.preventDefault();});
editor.addEventListener('click',function(ev){if(ev.target.closest('a'))ev.preventDefault();});
editor.addEventListener('focus',function(){updateToolbar(state);});
editor.addEventListener('blur',function(){saveSelection(state);});
source.addEventListener('invalid',function(ev){ev.preventDefault();validSource(state,true);focusState(state,false);});
return state;
}
function enhance(root){
if(root.nodeType===1&&root.tagName==='TEXTAREA'&&root.closest('.rich-editor'))enhanceSource(root);
if(root.querySelectorAll)root.querySelectorAll('.rich-editor textarea').forEach(enhanceSource);
}
function sourceFor(node){
if(!node||node.nodeType!==1)return null;
if(node.tagName==='TEXTAREA')return node;
var editor=node.closest('.rich-visual-editor'),state=editor&&surfaces.get(editor);
return state?state.source:null;
}
function focusField(field,end){
if(!field)return;
var state=sources.get(field)||(field.tagName==='TEXTAREA'&&enhanceSource(field));
if(state)focusState(state,!!end);
else{field.focus();if(end&&typeof field.setSelectionRange==='function')field.setSelectionRange(field.value.length,field.value.length);}
}
function insertText(field,value,onInserted){
var state=sources.get(field)||(field&&field.tagName==='TEXTAREA'&&enhanceSource(field));
if(!state)return false;
var accepted=insertVisualText(state,value);if(accepted&&typeof onInserted==='function')onInserted();return true;
}
function validateForm(form){
var valid=true;
form.querySelectorAll('.rich-editor textarea').forEach(function(source){
var state=sources.get(source)||enhanceSource(source);
if(state&&state.composing){
state.status.textContent='Termina de escribir antes de guardar.';state.status.hidden=false;
valid=false;return;
}
if(state&&(!sync(state)||!validSource(state,true))){
if(valid)focusState(state,false);
valid=false;
}
});
return valid;
}
document.addEventListener('selectionchange',function(){
var selection=window.getSelection(),node=selection&&selection.anchorNode;
var element=node&&(node.nodeType===1?node:node.parentElement);
var editor=element&&element.closest('.rich-visual-editor'),state=editor&&surfaces.get(editor);
if(state)saveSelection(state);
});
document.addEventListener('focusin',function(ev){
if(!activeToolbarState)return;
var wrap=activeToolbarState.source.closest('.rich-editor');
if(!wrap||!wrap.contains(ev.target))clearToolbar(activeToolbarState);
});
document.addEventListener('mousedown',function(ev){
if(ev.target.closest('[data-rich-command]'))ev.preventDefault();
});
document.addEventListener('click',function(ev){
var btn=ev.target.closest('[data-rich-command]');if(!btn)return;
var wrap=btn.closest('.rich-editor'),area=wrap&&wrap.querySelector('textarea');if(!area)return;
var state=sources.get(area)||enhanceSource(area);
if(state)applyVisual(state,btn.dataset.richCommand);else apply(area,btn.dataset.richCommand);
});
document.addEventListener('keydown',function(ev){
var source=sourceFor(ev.target);
if(!source||!source.closest('.rich-editor')||!(ev.ctrlKey||ev.metaKey)||ev.isComposing)return;
var k=ev.key.toLowerCase(),cmd=k==='b'?'bold':k==='i'?'italic':k==='u'?'underline':'';
if(!cmd)return;ev.preventDefault();
var state=sources.get(source);if(state)applyVisual(state,cmd);else apply(source,cmd);
});
document.addEventListener('reset',function(ev){
var form=ev.target;
queueMicrotask(function(){
form.querySelectorAll('.rich-editor textarea').forEach(function(source){
var state=sources.get(source);if(state){state.editor.innerHTML=renderRich(source.value);state.lastGoodHTML=state.editor.innerHTML;state.range=null;state.composing=false;clearToolbar(state);validSource(state,false);}
});
});
});
function startEditor(){
enhance(document);
if(typeof MutationObserver==='function')new MutationObserver(function(records){
records.forEach(function(record){record.addedNodes.forEach(enhance);});
}).observe(document.body,{childList:true,subtree:true});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',startEditor);else startEditor();
function preview(md){
var node=document.createElement('div');node.innerHTML=renderRich(md);
node.querySelectorAll('br').forEach(function(br){br.replaceWith(document.createTextNode(' '));});
node.querySelectorAll('div,p,h1,h2,h3,h4,h5,h6,li,blockquote,hr').forEach(function(block){block.append(document.createTextNode(' '));});
return (node.textContent||'').replace(/\s+/g,' ').trim();
}
root.RichText={render:renderRich,renderCvSummary:renderCvSummary,preview:preview,toolbarHTML:toolbarHTML,
inList:inList,sourceFor:sourceFor,focusField:focusField,insertText:insertText,validateForm:validateForm};
})(window);
