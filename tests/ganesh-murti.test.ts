import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
describe('Shri Ganesh murti',()=>{
 it('label + detailed features, drawn only in mandir, procedural',()=>{
  const art=readFileSync('client/ganesh-art.ts','utf8');
  const interior=readFileSync('client/interior-art.ts','utf8');
  expect(art).toContain('SHRI GANESH');
  for(const f of ['mukut','curved-trunk','modak','marigold-garland','mouse-vahana','diyas'])expect(art).toContain(f);
  expect(interior).toContain('if (mandir) drawGaneshMurti');
  expect(art).not.toMatch(/https?:|load\.image|\.png|\.jpg/);
 });
});
