/* Markdown seguro para lectura y escritura en el portal. */
(function(root){
'use strict';
function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c];});}
function url(v){v=String(v||'').trim();return /^(https?:\/\/|mailto:)/i.test(v)?v:'';}
// Parse a constrained Markdown subset; escape each literal exactly once.
// Do not perform replacements over generated HTML or link attributes.
var delimiters=[['***','strong><em'],['___','strong><em'],['**','strong'],['__','strong'],['++','u'],['~~','del'],['*','em'],['_','em']];
function escapedAt(text,index){
var count=0;while(index>0&&text.charAt(--index)==='\\')count++;return count%2===1;
}
function findClose(text,marker,start){
var i=text.indexOf(marker,start);
while(i>=0){
if(!escapedAt(text,i)){
if(marker.length!==1||(text[i-1]!==marker&&text[i+1]!==marker))return i;
}
i=text.indexOf(marker,i+marker.length);
}
return -1;
}
function inline(value,depth){
var text=String(value==null?'':value),out='',i=0;
depth=depth||0;
if(depth>12)return esc(text);
while(i<text.length){
var ch=text[i];
if(ch==='\\'&&i+1<text.length&&/[\\*_\x60~+\[\]#>.)-]/.test(text[i+1])){out+=esc(text[i+1]);i+=2;continue;}
if(ch==='\x60'){
var codeEnd=findClose(text,'\x60',i+1);
if(codeEnd>i+1&&text.slice(i+1,codeEnd).indexOf('\n')===-1){out+='<code>'+esc(text.slice(i+1,codeEnd).replace(/\\([\\\x60])/g,'$1'))+'</code>';i=codeEnd+1;continue;}
}
if(ch==='['){
var labelEnd=findClose(text,'](',i+1);
if(labelEnd>i+1){
var linkEnd=text.indexOf(')',labelEnd+2);
if(linkEnd>labelEnd+2){
var href=url(text.slice(labelEnd+2,linkEnd));
if(href&&!/\s/.test(href)&&text.slice(i+1,linkEnd).indexOf('\n')===-1){
out+='<a href="'+esc(href)+'" target="_blank" rel="noopener noreferrer">'+inline(text.slice(i+1,labelEnd),depth+1)+'</a>';i=linkEnd+1;continue;
}
}
}
}
var found=false;
for(var d=0;d<delimiters.length;d++){
var marker=delimiters[d][0],tag=delimiters[d][1];
if(text.slice(i,i+marker.length)!==marker)continue;
if(marker==='_'&&i>0&&/[\p{L}\p{N}]/u.test(text[i-1]))continue;
var j=findClose(text,marker,i+marker.length);
if(j<=i+marker.length||text.slice(i+marker.length,j).indexOf('\n')!==-1)continue;
var inner=text.slice(i+marker.length,j);
if(!inner.trim())continue;
var content=inline(inner,depth+1);
out+=tag==='strong><em'?'<strong><em>'+content+'</em></strong>':'<'+tag+'>'+content+'</'+tag+'>';i=j+marker.length;found=true;break;
}
if(!found){out+=esc(ch);i++;}
}
return out;
}
function render(md){
var lines=String(md==null?'':md).replace(/\r\n?/g,'\n').split('\n'),out=[],p=[],list='';
function flush(){if(p.length){out.push('<p>'+inline(p.join('\n')).replace(/\n/g,'<br>')+'</p>');p=[];}}
function close(){if(list){out.push('</'+list+'>');list='';}}
lines.forEach(function(line){
var h=/^(#{1,6})\s+(.+)$/.exec(line)||/^(#{1,6})(?!#)([^#].*?)\1\s*$/.exec(line),b=/^\s*[-*+]\s+(.+)$/.exec(line),o=/^\s*\d+[.)]\s+(.+)$/.exec(line);
if(!line.trim()){flush();close();return;}
if(/^\s*([-*_])\1\1+\s*$/.test(line)){flush();close();out.push('<hr>');return;}
if(h){flush();close();var n=h[1].length;out.push('<h'+n+'>'+inline(h[2].replace(/\s+#+\s*$/,''))+'</h'+n+'>');return;}
if(/^>\s?/.test(line)){flush();close();out.push('<blockquote>'+inline(line.replace(/^>\s?/,''))+'</blockquote>');return;}
if(b||o){flush();var type=b?'ul':'ol';if(list!==type){close();out.push('<'+type+'>');list=type;}out.push('<li>'+inline((b||o)[1])+'</li>');return;}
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
return render(normalized.join('\n'));
}
function toolbarHTML(){
var items=[['bold','<strong>B</strong>','Negrita'],['italic','<em>I</em>','Cursiva'],['underline','<u>U</u>','Subrayado'],['strike','<s>S</s>','Tachado'],['sep','',''],['heading','H','Subtítulo'],['bullet','•','Viñetas'],['ordered','1.','Lista numerada'],['quote','❝','Cita'],['link','↗','Enlace']];
return '<div class="rich-toolbar" role="toolbar" aria-label="Formato de texto">'+items.map(function(x){return x[0]==='sep'?'<span class="rich-toolbar-separator" aria-hidden="true"></span>':'<button type="button" data-rich-command="'+x[0]+'" aria-label="'+x[2]+'" title="'+x[2]+'">'+x[1]+'</button>';}).join('')+'</div>';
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
function literalMarkdown(value){
return String(value||'').replace(/\u00a0/g,' ').replace(/[\\\x60*_~+\[\]#>]/g,function(c){return '\\'+c;})
.replace(/(^|\n)([ \t]*)(-|\d+[.)])(?=\s)/g,function(_,a,b,c){return a+b+(c==='-'?'\\-':c.slice(0,-1)+'\\'+c.slice(-1));});
}
function marked(marker,value){
return value.split('\n').map(function(line){
var match=/^(\s*)(.*?)(\s*)$/.exec(line);
return match&&match[2]?match[1]+marker+match[2]+marker+match[3]:line;
}).join('\n');
}
function inlineChildren(node){return Array.from(node.childNodes).map(inlineNode).join('');}
function inlineNode(node){
if(node.nodeType===3)return literalMarkdown(node.nodeValue);
if(node.nodeType!==1)return '';
var tag=node.tagName.toUpperCase();
if(tag==='BR')return '\n';
if(/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|IMG|SVG)$/.test(tag))return '';
if(tag==='CODE'){
var code=node.textContent.replace(/[\r\n]+/g,' ');
return code?'\x60'+code.replace(/[\\\x60]/g,function(c){return '\\'+c;})+'\x60':'';
}
var body=inlineChildren(node),style=node.style||{};
if(tag==='A'){
var href=url(node.getAttribute('href'));
return href&&!/\s/.test(href)&&body?'['+body.replace(/\n/g,' ')+']('+href.replace(/[()]/g,function(c){return c==='('?'%28':'%29';})+')':body;
}
var decoration=String(style.textDecorationLine||style.textDecoration||'');
if(tag==='U'||/\bunderline\b/.test(decoration))body=marked('++',body);
if(tag==='S'||tag==='STRIKE'||tag==='DEL'||/\bline-through\b/.test(decoration))body=marked('~~',body);
if(tag==='I'||tag==='EM'||style.fontStyle==='italic')body=marked('_',body);
if(tag==='B'||tag==='STRONG'||style.fontWeight==='bold'||Number(style.fontWeight)>=600)body=marked('**',body);
if(/^(DIV|P|H[1-6]|BLOCKQUOTE)$/.test(tag))return '\n'+body+'\n';
return body;
}
function listMarkdown(node){
var entries=[],counter=Number(node.getAttribute('start'))||1;
Array.from(node.children).forEach(function(item){
if(item.tagName!=='LI')return;
var text='',nested=[];
Array.from(item.childNodes).forEach(function(child){
if(child.nodeType===1&&/^(UL|OL)$/.test(child.tagName))nested.push(listMarkdown(child));
else text+=inlineNode(child);
});
var prefix=node.tagName==='OL'?(counter++)+'. ':'- ';
text=text.trim().replace(/\n+/g,' ');
if(text)entries.push(prefix+text);
nested.forEach(function(line){if(line)entries.push(line);});
});
return entries.join('\n');
}
function serializeEditor(editor){
var blocks=[],run='';
function flush(){if(run.trim())blocks.push(run.trim());run='';}
Array.from(editor.childNodes).forEach(function(node){
var tag=node.nodeType===1?node.tagName:'';
if(/^(UL|OL|P|DIV|H[1-6]|BLOCKQUOTE|HR)$/.test(tag)){
flush();
var body;
if(tag==='UL'||tag==='OL')body=listMarkdown(node);
else if(tag==='HR')body='---';
else{
body=inlineChildren(node).trim();
if(/^H[1-6]$/.test(tag)&&body)body='#'.repeat(Math.min(4,Number(tag[1])))+' '+body.replace(/\n+/g,' ');
else if(tag==='BLOCKQUOTE'&&body)body=body.split('\n').map(function(line){return '> '+line;}).join('\n');
}
if(body)blocks.push(body);
}else run+=inlineNode(node);
});
flush();
return blocks.join('\n\n').trim();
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
var value=serializeEditor(state.editor);
if(state.source.value!==value){
state.source.value=value;
state.source.dispatchEvent(new Event('input',{bubbles:true}));
}
validSource(state,state.source.value.length>state.source.maxLength&&state.source.maxLength>=0);
}
function rangeInside(state,range){
return range&&state.editor.contains(range.startContainer)&&state.editor.contains(range.endContainer);
}
function saveSelection(state){
var selection=window.getSelection();
if(selection&&selection.rangeCount&&rangeInside(state,selection.getRangeAt(0)))state.range=selection.getRangeAt(0).cloneRange();
}
function focusState(state,end){
state.editor.focus();
var selection=window.getSelection();
if(!selection)return;
var range=!end&&rangeInside(state,state.range)?state.range.cloneRange():document.createRange();
if(end||!rangeInside(state,range)){range.selectNodeContents(state.editor);range.collapse(false);}
selection.removeAllRanges();selection.addRange(range);state.range=range.cloneRange();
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
sync(state);saveSelection(state);
}
function applyVisual(state,command){
focusState(state,false);
var native={bold:'bold',italic:'italic',underline:'underline',strike:'strikeThrough',bullet:'insertUnorderedList',ordered:'insertOrderedList'};
var before=state.editor.innerHTML;
document.execCommand('styleWithCSS',false,false);
if(native[command])document.execCommand(native[command],false,null);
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
editor.innerHTML=render(source.value);
status.className='rich-editor-status';status.setAttribute('role','status');status.hidden=true;
source.before(editor);source.after(status);
source.classList.add('rich-source');source.tabIndex=-1;source.setAttribute('aria-hidden','true');
var state={source:source,editor:editor,status:status,range:null};
sources.set(source,state);surfaces.set(editor,state);
labels.forEach(function(item){item.addEventListener('click',function(ev){if(ev.target===item){ev.preventDefault();focusState(state,false);}});});
editor.addEventListener('input',function(){sync(state);saveSelection(state);});
editor.addEventListener('paste',function(ev){ev.preventDefault();if(ev.clipboardData)insertVisualText(state,ev.clipboardData.getData('text/plain'));});
editor.addEventListener('drop',function(ev){ev.preventDefault();});
editor.addEventListener('click',function(ev){if(ev.target.closest('a'))ev.preventDefault();});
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
function insertText(field,value){
var state=sources.get(field)||(field&&field.tagName==='TEXTAREA'&&enhanceSource(field));
if(!state)return false;
insertVisualText(state,value);return true;
}
function validateForm(form){
var valid=true;
form.querySelectorAll('.rich-editor textarea').forEach(function(source){
var state=sources.get(source)||enhanceSource(source);
if(state&&!validSource(state,true)){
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
var state=sources.get(source);if(state){state.editor.innerHTML=render(source.value);state.range=null;validSource(state,false);}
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
var node=document.createElement('div');node.innerHTML=render(md);
node.querySelectorAll('br').forEach(function(br){br.replaceWith(document.createTextNode(' '));});
node.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,blockquote,hr').forEach(function(block){block.append(document.createTextNode(' '));});
return (node.textContent||'').replace(/\s+/g,' ').trim();
}
root.RichText={render:render,renderCvSummary:renderCvSummary,preview:preview,toolbarHTML:toolbarHTML,
sourceFor:sourceFor,focusField:focusField,insertText:insertText,validateForm:validateForm};
})(window);
