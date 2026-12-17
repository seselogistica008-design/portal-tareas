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
function cvInline(value,depth){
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
out+='<a href="'+esc(href)+'" target="_blank" rel="noopener noreferrer">'+cvInline(text.slice(i+1,labelEnd),depth+1)+'</a>';i=linkEnd+1;continue;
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
if(!inner.trim())continue;
var content=cvInline(inner,depth+1);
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
document.addEventListener('click',function(ev){var btn=ev.target.closest('[data-rich-command]');if(!btn)return;var wrap=btn.closest('.rich-editor');var area=wrap&&wrap.querySelector('textarea');if(!area){var parent=btn.parentElement&&btn.parentElement.parentElement;area=parent&&parent.querySelector('textarea');}if(area)apply(area,btn.dataset.richCommand);});
document.addEventListener('keydown',function(ev){var el=ev.target;if(!el||el.tagName!=='TEXTAREA'||!el.closest('.rich-editor')||!(ev.ctrlKey||ev.metaKey))return;var k=ev.key.toLowerCase(),cmd=k==='b'?'bold':k==='i'?'italic':k==='u'?'underline':'';if(cmd){ev.preventDefault();apply(el,cmd);}});
function preview(md){return String(md==null?'':md).replace(/\[([^\]]+)\]\((?:https?:\/\/[^)]+|mailto:[^)]+)\)/g,'$1').replace(/^\s{0,3}#{1,4}\s+/gm,'').replace(/^\s*>\s?/gm,'').replace(/^\s*(?:[-*+] |\d+[.)] )/gm,'').replace(/\*\*|__|~~|\+\+|[*_`]/g,'').replace(/\n+/g,' ').trim();}
root.RichText={render:render,renderCvSummary:renderCvSummary,preview:preview,toolbarHTML:toolbarHTML};
})(window);
