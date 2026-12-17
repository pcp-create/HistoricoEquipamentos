import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';

test('reorders imported points with their measurements and spectra in saved project and report',async({page})=>{
 await page.goto('/tools/vibration-report.html');
 await page.getByRole('button',{name:'Novo relatório',exact:true}).click();
 const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHfsAAAAASUVORK5CYII=';
 const project={version:3,title:'Análise',serviceOrder:'15791',equipments:[{id:'eq',machine:'Compressor',client:'Cliente',selected:true,status:'Não avaliado',date:'08/12/2026',components:[{name:'Motor',date:'08/12/2026',points:[
  {name:'01H',velocity:1,acceleration:'',peak:''},
  {name:'02H',velocity:2,acceleration:'',peak:''},
  {name:'03H',velocity:3,acceleration:'',peak:'',spectra:{velocity:{name:'03H.png',data:image}}},
 ]}]}]};
 await page.locator('#openProject').setInputFiles({name:'points.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))});
 await page.getByRole('combobox',{name:'Posição de 03H'}).selectOption('0');
 const rows=page.locator('.component tbody > tr:not(.spectrum-editor-row)');
 await expect(rows.nth(0).locator('input').first()).toHaveValue('03H');
 await expect(rows.nth(0).locator('input').nth(1)).toHaveValue('3');
 await expect(rows.nth(1).locator('input').first()).toHaveValue('01H');
 await expect(rows.nth(2).locator('input').first()).toHaveValue('02H');
 const download=page.waitForEvent('download');await page.locator('#saveProject').click();
 const saved=JSON.parse(await readFile((await (await download).path())!,'utf8'));
 expect(saved.equipments[0].components[0].points.map((point:any)=>point.name)).toEqual(['03H','01H','02H']);
 expect(saved.equipments[0].components[0].points[0].spectra.velocity.name).toBe('03H.png');
 const popup=page.waitForEvent('popup');await page.locator('#preview').click();const report=await popup;
 await expect(report.locator('.v-measure tbody tr:not(.v-group) td:first-child').first()).toHaveText('03H');
 await expect(report.locator('.v-point-heading b').first()).toHaveText('03H');
});
