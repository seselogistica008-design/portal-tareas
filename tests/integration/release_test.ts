import { validSpecialImage } from '../../supabase/functions/_shared/special-image.ts';
import { runNarrativeCv } from '../../supabase/functions/_shared/cv/narrative-analysis.ts';
import type { StructuredProvider, StructuredRequest } from '../../supabase/functions/_shared/cv/ai/types.ts';

function check(condition: unknown, label: string): asserts condition {
  if (!condition) throw new Error(label);
}
const bytes = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

Deno.test('special photo: structural format, dimensions and invalid input', () => {
  const png = bytes('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN1sAAAAASUVORK5CYII=');
  const webp = bytes('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA');
  const corrupt = png.slice(); corrupt[0] = 0;
  const large = png.slice(); new DataView(large.buffer).setUint32(16,1601);
  const cases: [Uint8Array,string,boolean][] = [
    [png,'image/png',true], [webp,'image/webp',true], [png,'image/webp',false],
    [corrupt,'image/png',false], [png.slice(0,-1),'image/png',false],
    [large,'image/png',false], [Uint8Array.from([...png,1]),'image/png',false],
    [png,'image/jpeg',false], [png,'application/octet-stream',true],
    [webp,'application/octet-stream',true], [png,'',true],
    [webp,'IMAGE/WEBP; charset=binary',true], [corrupt,'application/octet-stream',false],
    [png.slice(0,-1),'application/octet-stream',false],
    [png,'image/svg+xml',false], [large,'application/octet-stream',false]
  ];
  for (const [data,mime,expected] of cases) check(validSpecialImage(data,mime)===expected, 'photo '+mime+' '+expected);
});

function provider(json: unknown) {
  const calls: StructuredRequest[] = [];
  const mock: StructuredProvider = {
    id:'openai', model:'synthetic-model', supportsPdfVision:true,
    async generate(request) { calls.push(request); return {json,usage:{inputTokens:10,outputTokens:20},model:'synthetic-model'}; }
  };
  return {mock,calls};
}
const cv = 'Ana Pérez López\nExperiencia de soporte técnico y mantenimiento de equipos.';
const answer = {candidate_name:'Ana Pérez López',paragraphs:['Tiene experiencia de soporte técnico.'],pending:[],conclusion:'El documento describe soporte técnico.'};

Deno.test('narrative: exactly one provider call, stored summary, no fact inventory', async () => {
  const {mock,calls}=provider(answer);
  const result=await runNarrativeCv({mode:'text',text:cv,nameEvidence:cv},mock);
  check(calls.length===1,'one provider call');
  check(calls[0].user.includes('texto_extraido')&&!calls[0].pdfBytes,'text only');
  check(result.profile.candidate.full_name==='Ana Pérez López','literal name');
  check(result.profile.experience.length===0&&result.profile.education.length===0,'no fact inventory');
  check(result.chatInitial.text===result.profile.summary&&result.analysis.analysis.summary===result.profile.summary,'one persisted summary');
});

Deno.test('narrative: malformed output never triggers another request', async () => {
  const {mock,calls}=provider({...answer,paragraphs:[]});
  let failed=false; try { await runNarrativeCv({mode:'text',text:cv,nameEvidence:cv},mock); } catch {failed=true;}
  check(failed&&calls.length===1,'invalid result fails without retry');
});

Deno.test('narrative: name without local evidence remains null; visual path sends original', async () => {
  const {mock,calls}=provider(answer);
  const pdf = new Uint8Array([37,80,68,70]);
  const result=await runNarrativeCv({mode:'visual',text:'',nameEvidence:'',pdfBytes:pdf},mock);
  check(calls.length===1&&calls[0].pdfBytes===pdf,'single visual request');
  check(result.profile.candidate.full_name===null,'do not invent local name evidence');
});

Deno.test('narrative: name longer than database limit is not persisted', async () => {
  const name='A'.repeat(80)+' '+'B'.repeat(80);
  const {mock,calls}=provider({...answer,candidate_name:name});
  const result=await runNarrativeCv({mode:'text',text:name+'\n'+cv,nameEvidence:name},mock);
  check(calls.length===1&&result.profile.candidate.full_name===null,'database limit');
});
